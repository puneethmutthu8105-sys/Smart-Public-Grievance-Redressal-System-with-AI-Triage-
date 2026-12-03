"""
AI Classification service — Phase 3 hardened version.

Changes from Phase 1:
  - Priority boosting for location-sensitive factors (school, hospital, highway)
  - Retry logic on transient API failures (up to 2 attempts)
  - Richer rule-based fallback with sentiment analysis
  - `estimate_severity_boost` for urgency scoring
  - `mock_verify_resolution` returns `needs_review=True` (not auto-approve)
  - `reclassify_complaint` for forced admin re-run
"""
import json
import re
import base64
import logging
import asyncio
from typing import Optional, Any
from pathlib import Path

from app.core.config import settings

logger = logging.getLogger(__name__)

# ── Prompts ───────────────────────────────────────────────────────────────────

CLASSIFICATION_SYSTEM_PROMPT = """You are an AI assistant for a Smart Public Grievance Redressal System in an Indian city (Bangalore/Bengaluru).
Your job is to classify citizen complaints. Return STRICT JSON only — no markdown, no prose, no explanation outside the JSON.

Required output format (all fields mandatory):
{
  "category": "<one of: Roads, Water Supply, Drainage, Electricity, Garbage, Street Lights, Parks, Public Safety, Noise, Building/Property, Health, Environment, Other>",
  "department": "<responsible city department name>",
  "priority": "<one of: Critical, High, Medium, Low>",
  "urgency_score": <integer 0-100>,
  "reasoning": "<2-3 sentences explaining your classification decision>",
  "sentiment": "<one of: Angry, Frustrated, Neutral, Positive>",
  "affected_estimate": "<rough estimate: e.g. '50+ residents', '1 household', '500m stretch'>",
  "location_sensitive": <true if near school/hospital/highway/heritage site, false otherwise>,
  "safety_risk": <true if there is an immediate physical danger, false otherwise>
}

Priority guidelines:
- Critical (80-100): Immediate public safety risk — open manholes, live electrical wires, structural collapse, sewage overflow near hospital/school
- High (60-79): Affects 50+ people, near school/hospital, major water shortage, road damage on arterial road
- Medium (40-59): Localised quality-of-life issue, affects a street or housing society
- Low (0-39): Minor cosmetic issue, single property, non-urgent

Sentiment guidelines:
- Angry: Complaint uses ALL CAPS, exclamation marks, words like "useless", "shameful", "disgusting"
- Frustrated: Repeated attempts ("again", "still", "for the Nth time"), mentions past failures
- Neutral: Factual description without emotional language
- Positive: Polite tone, says "please", "requesting", "kindly"
"""

RESOLUTION_SYSTEM_PROMPT = """You are a civic infrastructure quality inspector verifying whether a complaint has been resolved.
You will be shown a BEFORE image (the original complaint) and an AFTER image (the claimed resolution).
Return STRICT JSON only — no markdown, no prose.

Required output:
{
  "issue_resolved": <true or false>,
  "confidence": <float 0.0-1.0>,
  "explanation": "<what you observe in both images and your verdict, 2-4 sentences>",
  "before_description": "<brief description of the problem in the before image>",
  "after_description": "<brief description of what you see in the after image>",
  "needs_review": <true if confidence < 0.7 or you cannot clearly tell, false otherwise>,
  "concerns": "<any remaining issues or caveats, or empty string>"
}

Be conservative: if images are unclear, blurry, or show different locations, set needs_review=true and confidence below 0.7.
"""


# ── Rule-based fallback classifier ────────────────────────────────────────────

# (keyword_list, category, department, base_priority, base_urgency_score)
_RULES = [
    (["pothole", "crater", "road broken", "road damage", "road cave"],
     "Roads", "BBMP Roads & Infrastructure", "High", 65),
    (["road", "pavement", "footpath", "speed breaker", "divider"],
     "Roads", "BBMP Roads & Infrastructure", "Medium", 50),
    (["water supply", "no water", "water shortage", "dry tap", "borewell"],
     "Water Supply", "BWSSB Water Supply", "High", 70),
    (["water pipe", "pipe burst", "pipe leak", "water leak"],
     "Water Supply", "BWSSB Water Supply", "High", 72),
    (["drain overflow", "sewage overflow", "manhole open", "manhole uncovered"],
     "Drainage", "BBMP Drainage", "Critical", 88),
    (["drain", "drainage", "sewage", "flood", "waterlogging", "clog"],
     "Drainage", "BBMP Drainage", "High", 68),
    (["no power", "power cut", "power outage", "electricity gone", "transformer"],
     "Electricity", "BESCOM Electricity", "High", 70),
    (["live wire", "wire hanging", "electric shock", "electric hazard"],
     "Electricity", "BESCOM Electricity", "Critical", 92),
    (["electric", "power", "voltage", "street light out"],
     "Electricity", "BESCOM Electricity", "Medium", 52),
    (["garbage", "waste", "trash", "dump", "litter", "municipal waste"],
     "Garbage", "BBMP Solid Waste Management", "Medium", 50),
    (["street light", "street lamp", "lamp post", "dark road"],
     "Street Lights", "BESCOM Electricity", "Medium", 45),
    (["park", "garden", "playground", "tree fallen"],
     "Parks", "BBMP Parks", "Low", 30),
    (["safety", "crime", "accident", "stray dog", "attack"],
     "Public Safety", "General Administration", "High", 65),
    (["noise", "sound", "loud music", "construction noise"],
     "Noise", "BBMP", "Medium", 42),
    (["illegal construction", "encroach", "unauthorized building"],
     "Building/Property", "BBMP Building Regulation", "High", 60),
    (["pollution", "factory", "effluent", "environment"],
     "Environment", "BBMP Environment", "High", 62),
    (["hospital", "clinic", "health", "disease", "epidemic"],
     "Health", "BBMP Health", "High", 68),
]

_LOCATION_BOOSTERS = ["school", "hospital", "clinic", "highway", "arterial", "main road",
                       "heritage", "metro", "flyover", "temple", "church", "mosque"]
_SAFETY_KEYWORDS = ["manhole", "live wire", "electric shock", "collapse", "fall",
                    "sewage overflow", "accident", "attack", "flood"]
_ANGRY_KEYWORDS = ["useless", "shameful", "disgusting", "incompetent", "pathetic",
                   "no action", "corrupt", "bribe", "worst"]
_FRUSTRATED_KEYWORDS = ["again", "still not", "third time", "repeated", "months",
                        "years", "complained before", "no response", "ignored"]


def _detect_sentiment(text: str) -> str:
    t = text.lower()
    if any(k in t for k in _ANGRY_KEYWORDS) or text != text.lower() and "!" in text:
        return "Angry"
    if any(k in t for k in _FRUSTRATED_KEYWORDS):
        return "Frustrated"
    if any(w in t for w in ["please", "kindly", "request", "politely"]):
        return "Positive"
    return "Neutral"


def _rule_based_classify(title: str, description: str) -> dict:
    """
    Keyword-based fallback with priority boosting for location sensitivity.
    """
    text = (title + " " + description).lower()
    result = None

    for keywords, category, dept, priority, score in _RULES:
        if any(k in text for k in keywords):
            result = {
                "category": category,
                "department": dept,
                "priority": priority,
                "urgency_score": score,
                "reasoning": f"Rule-based: matched {category} keywords in complaint text.",
                "sentiment": _detect_sentiment(title + " " + description),
                "affected_estimate": "Unknown",
                "location_sensitive": False,
                "safety_risk": False,
            }
            break

    if result is None:
        result = {
            "category": "Other",
            "department": "General Administration",
            "priority": "Medium",
            "urgency_score": 40,
            "reasoning": "Could not match specific category — assigned to General Administration.",
            "sentiment": _detect_sentiment(title + " " + description),
            "affected_estimate": "Unknown",
            "location_sensitive": False,
            "safety_risk": False,
        }

    # Location sensitivity boost
    if any(k in text for k in _LOCATION_BOOSTERS):
        result["location_sensitive"] = True
        result["urgency_score"] = min(100, result["urgency_score"] + 10)
        if result["priority"] == "Medium":
            result["priority"] = "High"

    # Safety risk boost
    if any(k in text for k in _SAFETY_KEYWORDS):
        result["safety_risk"] = True
        result["urgency_score"] = min(100, result["urgency_score"] + 15)
        if result["priority"] in ("Medium", "High"):
            result["priority"] = "Critical" if result["urgency_score"] >= 80 else "High"

    return result


def _parse_llm_json(raw: str) -> dict:
    """Strip markdown fences and parse JSON from LLM response."""
    cleaned = re.sub(r"```(?:json)?", "", raw).strip("` \n")
    # Sometimes models wrap in extra prose — try to extract just the JSON object
    match = re.search(r'\{.*\}', cleaned, re.DOTALL)
    if match:
        cleaned = match.group(0)
    return json.loads(cleaned)


def _validate_classification(result: dict) -> dict:
    """Ensure all required fields are present and valid."""
    valid_categories = {
        "Roads", "Water Supply", "Drainage", "Electricity", "Garbage",
        "Street Lights", "Parks", "Public Safety", "Noise",
        "Building/Property", "Health", "Environment", "Other",
    }
    valid_priorities = {"Critical", "High", "Medium", "Low"}
    valid_sentiments = {"Angry", "Frustrated", "Neutral", "Positive"}

    if result.get("category") not in valid_categories:
        result["category"] = "Other"
    if result.get("priority") not in valid_priorities:
        result["priority"] = "Medium"
    if result.get("sentiment") not in valid_sentiments:
        result["sentiment"] = "Neutral"

    score = result.get("urgency_score", 50)
    result["urgency_score"] = max(0, min(100, int(score)))

    # Ensure boolean fields
    result.setdefault("location_sensitive", False)
    result.setdefault("safety_risk", False)
    result.setdefault("affected_estimate", "Unknown")

    return result


# ── Main classify entry point ─────────────────────────────────────────────────

async def classify_complaint(title: str, description: str, language: str = "en") -> dict:
    """
    Classify a complaint using the configured AI provider.
    Falls back to rule-based if no API key or on failure.
    """
    if settings.AI_PROVIDER == "anthropic" and settings.ANTHROPIC_API_KEY:
        return await _classify_anthropic(title, description, language)
    elif settings.AI_PROVIDER == "google" and settings.GOOGLE_API_KEY:
        return await _classify_gemini(title, description, language)
    else:
        logger.info("No AI API key configured — using rule-based fallback classifier")
        return _rule_based_classify(title, description)


async def _classify_with_retry(fn, *args, retries: int = 2) -> dict:
    """Call `fn(*args)` with up to `retries` attempts on transient errors."""
    last_exc = None
    for attempt in range(retries):
        try:
            return await fn(*args)
        except Exception as exc:
            last_exc = exc
            if attempt < retries - 1:
                await asyncio.sleep(1.5 ** attempt)  # 1.5s, 2.25s backoff
            logger.warning(f"AI call attempt {attempt + 1} failed: {exc}")
    # All retries exhausted — fall back
    logger.error(f"AI classification failed after {retries} attempts: {last_exc}")
    title, description = args[0], args[1]
    return _rule_based_classify(title, description)


async def _classify_anthropic(title: str, description: str, language: str) -> dict:
    async def _call():
        import anthropic
        client = anthropic.AsyncAnthropic(api_key=settings.ANTHROPIC_API_KEY)
        user_msg = (
            f"Title: {title}\n\n"
            f"Description: {description}\n\n"
            f"Language of complaint: {language}\n\n"
            "Classify this complaint and return JSON."
        )
        response = await client.messages.create(
            model=settings.AI_MODEL,
            max_tokens=600,
            system=CLASSIFICATION_SYSTEM_PROMPT,
            messages=[{"role": "user", "content": user_msg}],
        )
        return _validate_classification(_parse_llm_json(response.content[0].text))

    return await _classify_with_retry(_call)


async def _classify_gemini(title: str, description: str, language: str) -> dict:
    async def _call():
        import google.generativeai as genai
        genai.configure(api_key=settings.GOOGLE_API_KEY)
        model = genai.GenerativeModel(settings.AI_MODEL)
        prompt = (
            CLASSIFICATION_SYSTEM_PROMPT
            + f"\n\nTitle: {title}\nDescription: {description}\nLanguage: {language}\n\n"
            "Return JSON classification."
        )
        response = await model.generate_content_async(prompt)
        return _validate_classification(_parse_llm_json(response.text))

    return await _classify_with_retry(_call)


# ── Resolution verification ───────────────────────────────────────────────────

async def verify_resolution(
    before_image_path: str,
    after_image_path: str,
    category: str,
) -> dict:
    """
    Compare before/after images using vision LLM.
    Returns {issue_resolved, confidence, explanation, before_description,
             after_description, needs_review, concerns}
    """
    if settings.AI_PROVIDER == "anthropic" and settings.ANTHROPIC_API_KEY:
        return await _verify_anthropic(before_image_path, after_image_path, category)
    elif settings.AI_PROVIDER == "google" and settings.GOOGLE_API_KEY:
        return await _verify_gemini(before_image_path, after_image_path, category)
    else:
        # Mock: needs_review=True, never auto-approves
        return {
            "issue_resolved": False,
            "confidence": 0.0,
            "explanation": "No AI vision key configured. Manual review required by supervisor.",
            "before_description": "Unable to analyse — no AI key",
            "after_description": "Unable to analyse — no AI key",
            "needs_review": True,
            "concerns": "AI verification unavailable; human review mandatory",
        }


def _load_image_b64(path: str) -> tuple[str, str]:
    """Load image file and return (base64_data, media_type)."""
    p = Path(path)
    suffix = p.suffix.lower()
    media_type_map = {
        ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
        ".png": "image/png", ".webp": "image/webp",
    }
    media_type = media_type_map.get(suffix, "image/jpeg")
    with open(p, "rb") as f:
        return base64.standard_b64encode(f.read()).decode(), media_type


async def _verify_anthropic(before_path: str, after_path: str, category: str) -> dict:
    try:
        import anthropic
        client = anthropic.AsyncAnthropic(api_key=settings.ANTHROPIC_API_KEY)
        before_b64, before_mt = _load_image_b64(before_path)
        after_b64, after_mt = _load_image_b64(after_path)
        response = await client.messages.create(
            model=settings.AI_VISION_MODEL,
            max_tokens=600,
            system=RESOLUTION_SYSTEM_PROMPT,
            messages=[{
                "role": "user",
                "content": [
                    {"type": "text", "text": f"Complaint category: {category}\n\nBEFORE image (the problem):"},
                    {"type": "image", "source": {"type": "base64", "media_type": before_mt, "data": before_b64}},
                    {"type": "text", "text": "AFTER image (claimed resolution):"},
                    {"type": "image", "source": {"type": "base64", "media_type": after_mt, "data": after_b64}},
                    {"type": "text", "text": "Has the civic issue been resolved? Return JSON."},
                ],
            }],
        )
        result = _parse_llm_json(response.content[0].text)
        result.setdefault("needs_review", result.get("confidence", 1.0) < 0.7)
        result.setdefault("concerns", "")
        return result
    except Exception as exc:
        logger.error(f"Anthropic vision verification failed: {exc}")
        return {
            "issue_resolved": False, "confidence": 0.0,
            "explanation": f"AI verification failed: {exc}. Manual review required.",
            "before_description": "N/A", "after_description": "N/A",
            "needs_review": True, "concerns": str(exc),
        }


async def _verify_gemini(before_path: str, after_path: str, category: str) -> dict:
    try:
        import google.generativeai as genai
        from PIL import Image as PILImage
        genai.configure(api_key=settings.GOOGLE_API_KEY)
        model = genai.GenerativeModel(settings.AI_VISION_MODEL)
        before_img = PILImage.open(before_path)
        after_img = PILImage.open(after_path)
        prompt = (
            RESOLUTION_SYSTEM_PROMPT
            + f"\nComplaint category: {category}\n"
            "First image is BEFORE, second is AFTER. Return JSON."
        )
        response = await model.generate_content_async([prompt, before_img, after_img])
        result = _parse_llm_json(response.text)
        result.setdefault("needs_review", result.get("confidence", 1.0) < 0.7)
        result.setdefault("concerns", "")
        return result
    except Exception as exc:
        logger.error(f"Gemini vision verification failed: {exc}")
        return {
            "issue_resolved": False, "confidence": 0.0,
            "explanation": f"AI verification failed: {exc}. Manual review required.",
            "before_description": "N/A", "after_description": "N/A",
            "needs_review": True, "concerns": str(exc),
        }


# ── Auto-suggest category (type-ahead) ───────────────────────────────────────

CATEGORIES = [
    "Roads", "Water Supply", "Drainage", "Electricity", "Garbage",
    "Street Lights", "Parks", "Public Safety", "Noise",
    "Building/Property", "Health", "Environment", "Other",
]


def auto_suggest_category(text: str) -> dict:
    """
    Lightweight keyword-based category suggestion for real-time type-ahead.
    Returns {category, confidence, alternatives}.
    Rule-based only (fast, no API call, used while user is still typing).
    """
    result = _rule_based_classify(text, "")
    main_cat = result["category"]
    # Score alternatives by partial match
    text_lower = text.lower()
    scored = []
    for cat in CATEGORIES:
        if cat == main_cat:
            continue
        for keywords, c, *_ in _RULES:
            if c == cat and any(k in text_lower for k in keywords):
                scored.append(cat)
                break
    alternatives = (scored + [c for c in CATEGORIES if c != main_cat and c not in scored])[:3]
    # Confidence: higher when safety keywords or location boosters present
    base = result["urgency_score"] / 100.0
    if result.get("safety_risk"):
        base = min(0.98, base + 0.15)
    elif result.get("location_sensitive"):
        base = min(0.95, base + 0.08)
    confidence = round(min(0.95, max(0.30, base)), 3)
    return {"category": main_cat, "confidence": confidence, "alternatives": alternatives}
