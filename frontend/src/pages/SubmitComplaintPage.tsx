/**
 * Smart Complaint Submission Page  (Phase 2 — full implementation)
 *
 * Features:
 *   - Multilingual form (English / Kannada / Hindi) with translated placeholders
 *   - Auto-suggest category from text as user types (debounced, 800ms)
 *   - In-app camera capture via GeoPhotoCapture component
 *   - GPS captured at shutter press; accuracy badge with colour coding
 *   - Voice-to-text with language-specific locale (en-IN / kn-IN / hi-IN)
 *   - Instant ticket ID on submit with copy button
 *   - Form validation via Zod + react-hook-form
 */
import { useState, useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'react-hot-toast'
import {
  Mic, MicOff, Loader2, CheckCircle2, Copy, ExternalLink,
  ChevronDown, ChevronUp, Info,
} from 'lucide-react'
import api, { getApiErrorDetail, getApiErrorMessage } from '@/services/api'
import Navbar from '@/components/common/Navbar'
import GeoPhotoCapture from '@/components/citizen/GeoPhotoCapture'
import type { GpsState } from '@/hooks/useGeolocation'

// ── Constants ─────────────────────────────────────────────────────────────────

const CATEGORIES = [
  'Roads', 'Water Supply', 'Drainage', 'Electricity', 'Garbage',
  'Street Lights', 'Parks', 'Public Safety', 'Noise',
  'Building/Property', 'Health', 'Environment', 'Other',
]

type Lang = 'en' | 'kn' | 'hi'

interface SpeechRecognitionAlternativeLike {
  transcript: string
}

interface SpeechRecognitionResultLike extends ArrayLike<SpeechRecognitionAlternativeLike> {
  isFinal: boolean
}

interface SpeechRecognitionResultEventLike {
  resultIndex: number
  results: ArrayLike<SpeechRecognitionResultLike>
}

interface SpeechRecognitionErrorEventLike {
  error: string
}

interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

interface SpeechRecognitionWindow extends Window {
  SpeechRecognition?: new () => SpeechRecognitionLike
  webkitSpeechRecognition?: new () => SpeechRecognitionLike
}

interface LangStrings {
  pageTitle: string
  pageSubtitle: string
  titleLabel: string
  titlePlaceholder: string
  descLabel: string
  descPlaceholder: string
  categoryLabel: string
  addrLabel: string
  addrPlaceholder: string
  wardPlaceholder: string
  geoPhotoLabel: string
  contactLabel: string
  contactOptional: string
  namePlaceholder: string
  emailPlaceholder: string
  phonePlaceholder: string
  submitBtn: string
  aiSuggests: string
  voiceBtn: string
  voiceStop: string
}

const STRINGS: Record<Lang, LangStrings> = {
  en: {
    pageTitle: 'Report a Civic Issue',
    pageSubtitle: 'AI-triaged and routed to the right department instantly',
    titleLabel: 'Issue Title',
    titlePlaceholder: 'e.g. Large pothole on MG Road near Brigade Junction',
    descLabel: 'Description',
    descPlaceholder: 'Describe the problem in detail — when did it start, who is affected, what dangers it poses…',
    categoryLabel: 'Category',
    addrLabel: 'Address / Location',
    addrPlaceholder: 'Street address or landmark',
    wardPlaceholder: 'Ward / Locality (e.g. Koramangala)',
    geoPhotoLabel: 'Geo-Tagged Photo',
    contactLabel: 'Contact Details',
    contactOptional: 'Optional — helps us update you',
    namePlaceholder: 'Your full name',
    emailPlaceholder: 'email@example.com',
    phonePlaceholder: '+91 phone number',
    submitBtn: 'Submit Complaint',
    aiSuggests: 'AI suggests:',
    voiceBtn: 'Voice',
    voiceStop: 'Stop',
  },
  kn: {
    pageTitle: 'ನಾಗರಿಕ ಸಮಸ್ಯೆ ವರದಿ ಮಾಡಿ',
    pageSubtitle: 'ಎಐ ತ್ವರಿತ ವರ್ಗೀಕರಣ ಮಾಡುತ್ತದೆ',
    titleLabel: 'ಸಮಸ್ಯೆಯ ಶೀರ್ಷಿಕೆ',
    titlePlaceholder: 'ಉದಾ: MG ರಸ್ತೆಯಲ್ಲಿ ದೊಡ್ಡ ಹಳ್ಳ',
    descLabel: 'ವಿವರಣೆ',
    descPlaceholder: 'ಸಮಸ್ಯೆಯನ್ನು ವಿವರವಾಗಿ ವಿವರಿಸಿ…',
    categoryLabel: 'ವರ್ಗ',
    addrLabel: 'ವಿಳಾಸ / ಸ್ಥಳ',
    addrPlaceholder: 'ರಸ್ತೆ ವಿಳಾಸ ಅಥವಾ ಗುರುತಿನ ಸ್ಥಳ',
    wardPlaceholder: 'ವಾರ್ಡ್ / ಪ್ರದೇಶ',
    geoPhotoLabel: 'ಭೂ-ಟ್ಯಾಗ್ ಫೋಟೋ',
    contactLabel: 'ಸಂಪರ್ಕ ವಿವರಗಳು',
    contactOptional: 'ಐಚ್ಛಿಕ',
    namePlaceholder: 'ನಿಮ್ಮ ಹೆಸರು',
    emailPlaceholder: 'ಇಮೇಲ್',
    phonePlaceholder: 'ಫೋನ್ ಸಂಖ್ಯೆ',
    submitBtn: 'ದೂರು ಸಲ್ಲಿಸಿ',
    aiSuggests: 'ಎಐ ಸಲಹೆ:',
    voiceBtn: 'ಧ್ವನಿ',
    voiceStop: 'ನಿಲ್ಲಿಸಿ',
  },
  hi: {
    pageTitle: 'नागरिक समस्या रिपोर्ट करें',
    pageSubtitle: 'AI तुरंत वर्गीकरण करेगा',
    titleLabel: 'समस्या का शीर्षक',
    titlePlaceholder: 'जैसे: MG रोड पर बड़ा गड्ढा',
    descLabel: 'विवरण',
    descPlaceholder: 'समस्या का विस्तार से विवरण दें — कब से है, कितने लोग प्रभावित हैं…',
    categoryLabel: 'श्रेणी',
    addrLabel: 'पता / स्थान',
    addrPlaceholder: 'सड़क का पता या लैंडमार्क',
    wardPlaceholder: 'वार्ड / इलाका',
    geoPhotoLabel: 'जियो-टैग्ड फोटो',
    contactLabel: 'संपर्क विवरण',
    contactOptional: 'वैकल्पिक',
    namePlaceholder: 'आपका नाम',
    emailPlaceholder: 'ईमेल',
    phonePlaceholder: 'फोन नंबर',
    submitBtn: 'शिकायत दर्ज करें',
    aiSuggests: 'AI सुझाव:',
    voiceBtn: 'आवाज़',
    voiceStop: 'रोकें',
  },
}

// ── Zod schema ────────────────────────────────────────────────────────────────

const schema = z.object({
  title: z.string().min(5, 'Title must be at least 5 characters').max(200),
  description: z.string().min(10, 'Please describe the issue in more detail').max(2000),
  category: z.string().optional(),
  address: z.string().optional(),
  ward: z.string().optional(),
  language: z.string().default('en'),
  submitter_name: z.string().optional(),
  submitter_email: z.string().email('Invalid email').optional().or(z.literal('')),
  submitter_phone: z.string().optional(),
})
type FormValues = z.infer<typeof schema>

interface SubmitSuccess {
  ticket_number: string
  id: number
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function SubmitComplaintPage() {
  const navigate = useNavigate()
  const [language, setLanguage] = useState<Lang>('en')
  const s = STRINGS[language]

  // Geo photo state (lifted up for form submission)
  const [capturedFile, setCapturedFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [photoGps, setPhotoGps] = useState<GpsState | null>(null)

  // Voice recording
  const [isRecording, setIsRecording] = useState(false)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)

  // Category suggestion
  const [suggestedCategory, setSuggestedCategory] = useState<string | null>(null)
  const [suggestionConfidence, setSuggestionConfidence] = useState<number>(0)
  const suggestTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Contact section collapse
  const [contactOpen, setContactOpen] = useState(false)

  // Submission
  const [submitSuccess, setSubmitSuccess] = useState<SubmitSuccess | null>(null)
  const [submitLoading, setSubmitLoading] = useState(false)

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { language: 'en' },
  })

  const titleValue = watch('title')
  const descValue = watch('description')

  // ── Auto-suggest category (debounced) ────────────────────────────────────────
  useEffect(() => {
    const text = `${titleValue ?? ''} ${descValue ?? ''}`.trim()
    if (text.length < 8) {
      setSuggestedCategory(null)
      return
    }
    if (suggestTimerRef.current) clearTimeout(suggestTimerRef.current)
    suggestTimerRef.current = setTimeout(async () => {
      try {
        const { data } = await api.get('/tickets/suggest-category', { params: { text } })
        setSuggestedCategory(data.category)
        setSuggestionConfidence(data.confidence)
      } catch {
        // silent — suggestion is best-effort
      }
    }, 800)
    return () => {
      if (suggestTimerRef.current) clearTimeout(suggestTimerRef.current)
    }
  }, [titleValue, descValue])

  // ── Language switch ───────────────────────────────────────────────────────────
  const switchLanguage = (lang: Lang) => {
    setLanguage(lang)
    setValue('language', lang)
    // Stop any ongoing voice recording when language changes
    if (isRecording) {
      recognitionRef.current?.stop()
      setIsRecording(false)
    }
  }

  // ── Voice to text ─────────────────────────────────────────────────────────────
  const toggleVoice = () => {
    const speechWindow = window as SpeechRecognitionWindow
    const SpeechRecognitionAPI =
      speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition

    if (!SpeechRecognitionAPI) {
      toast.error('Speech recognition is not supported in this browser.\nTry Chrome or Edge.')
      return
    }

    if (isRecording) {
      recognitionRef.current?.stop()
      setIsRecording(false)
      return
    }

    const localeMap: Record<Lang, string> = { en: 'en-IN', kn: 'kn-IN', hi: 'hi-IN' }
    const recognition = new SpeechRecognitionAPI()
    recognition.lang = localeMap[language]
    recognition.continuous = true        // keep recording until stopped
    recognition.interimResults = true    // show partial results
    recognition.maxAlternatives = 1

    let finalTranscript = ''

    recognition.onresult = (e) => {
      let interim = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript
        if (e.results[i].isFinal) {
          finalTranscript += t + ' '
        } else {
          interim = t
        }
      }
      const current = watch('description') || ''
      // Replace trailing interim content on each interim result
      const base = current.replace(/\s*\[…[^\]]*\]$/, '').trimEnd()
      if (interim) {
        setValue('description', `${base} ${finalTranscript}[…${interim}]`)
      } else {
        setValue('description', `${base} ${finalTranscript}`.trimStart())
      }
    }

    recognition.onerror = (e) => {
      const friendlyErrors: Record<string, string> = {
        'not-allowed': 'Microphone permission denied.',
        'no-speech': 'No speech detected. Try again.',
        'network': 'Network error during speech recognition.',
        'aborted': '',
      }
      const msg = friendlyErrors[e.error] ?? `Voice error: ${e.error}`
      if (msg) toast.error(msg)
      setIsRecording(false)
    }

    recognition.onend = () => {
      // Clean up interim markers
      const current = watch('description') || ''
      setValue('description', current.replace(/\s*\[…[^\]]*\]/, '').trimEnd())
      setIsRecording(false)
      if (finalTranscript.trim()) {
        toast.success('Voice transcribed successfully!')
      }
    }

    recognitionRef.current = recognition
    recognition.start()
    setIsRecording(true)
  }

  // ── Photo capture handler ──────────────────────────────────────────────────
  const handleCapture = (file: File, gps: GpsState | null) => {
    setCapturedFile(file)
    setPreviewUrl(URL.createObjectURL(file))
    setPhotoGps(gps)
    if (gps) {
      toast.success(`Photo captured! GPS: ±${gps.accuracy.toFixed(0)}m`)
    } else {
      toast('Photo captured without GPS — EXIF will be checked', { icon: '⚠️' })
    }
  }

  const handleClearPhoto = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setCapturedFile(null)
    setPreviewUrl(null)
    setPhotoGps(null)
  }

  // ── Form submit ───────────────────────────────────────────────────────────────
  const onSubmit = async (data: FormValues) => {
    setSubmitLoading(true)
    try {
      const form = new FormData()

      // Append all form text fields (skip empty strings)
      for (const [k, v] of Object.entries(data)) {
        if (v !== undefined && v !== '') form.append(k, String(v))
      }

      // GPS metadata
      if (photoGps) {
        form.append('latitude', String(photoGps.lat))
        form.append('longitude', String(photoGps.lng))
        form.append('gps_accuracy', String(photoGps.accuracy))
        form.append('capture_timestamp', photoGps.timestamp.toISOString())
      }

      // AI-suggested category fallback
      if (!data.category && suggestedCategory) {
        form.append('category', suggestedCategory)
      }

      // Photo
      if (capturedFile) form.append('photo', capturedFile)

      const res = await api.post('/tickets', form)
      setSubmitSuccess({ ticket_number: res.data.ticket_number, id: res.data.id })
    } catch (error: unknown) {
      const detail = getApiErrorDetail(error)
      if (Array.isArray(detail)) {
        // Pydantic validation errors
        const messages = detail
          .map((item) =>
            typeof item === 'object' && item !== null && 'msg' in item && typeof item.msg === 'string'
              ? item.msg
              : null
          )
          .filter((message): message is string => message !== null)
        toast.error(messages.join('; ') || 'Submission failed. Please try again.')
      } else {
        toast.error(getApiErrorMessage(error, 'Submission failed. Please try again.'))
      }
    } finally {
      setSubmitLoading(false)
    }
  }

  // ── Success screen ────────────────────────────────────────────────────────────
  if (submitSuccess) {
    return (
      <div className="min-h-screen bg-gray-50">
        <Navbar />
        <div className="flex items-center justify-center min-h-[calc(100vh-64px)] px-4 py-8">
          <div className="card max-w-md w-full text-center shadow-md">
            <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-10 h-10 text-green-600" />
            </div>
            <h2 className="text-2xl font-bold text-gray-900 mb-1">Submitted!</h2>
            <p className="text-gray-500 text-sm mb-5">
              Your complaint is being AI-classified and routed now.
            </p>

            {/* Ticket number with copy */}
            <div className="bg-primary-50 border border-primary-200 rounded-xl py-4 px-6 mb-5">
              <p className="text-xs text-gray-500 mb-1">Your Ticket ID</p>
              <p className="text-2xl font-mono font-bold text-primary-700 tracking-wide">
                {submitSuccess.ticket_number}
              </p>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(submitSuccess.ticket_number)
                  toast.success('Copied!')
                }}
                className="mt-2 flex items-center gap-1 text-xs text-primary-600 mx-auto hover:underline"
              >
                <Copy className="w-3 h-3" /> Copy ID
              </button>
            </div>

            <div className="bg-blue-50 rounded-xl p-3 mb-5 text-left text-xs text-blue-700">
              <p className="font-medium mb-1 flex items-center gap-1">
                <Info className="w-3.5 h-3.5" /> What happens next?
              </p>
              <ol className="list-decimal list-inside space-y-0.5">
                <li>AI classifies category, priority, and urgency score</li>
                <li>Auto-routed to the responsible department</li>
                <li>An officer is assigned and will act within SLA</li>
                <li>You can track progress anytime with your ticket ID</li>
              </ol>
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => navigate(`/track/${submitSuccess.ticket_number}`)}
                className="btn-primary flex-1 flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="w-4 h-4" />
                Track Status
              </button>
              <button
                onClick={() => {
                  setSubmitSuccess(null)
                  setCapturedFile(null)
                  setPreviewUrl(null)
                  setPhotoGps(null)
                  setSuggestedCategory(null)
                }}
                className="btn-secondary flex-1"
              >
                Submit Another
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  // ── Main form ─────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-gray-50">
      <Navbar />
      <div className="max-w-2xl mx-auto px-4 py-6 pb-16">

        {/* Page header */}
        <div className="mb-5">
          <h1 className="text-2xl font-bold text-gray-900">{s.pageTitle}</h1>
          <p className="text-gray-500 text-sm mt-0.5">{s.pageSubtitle}</p>
        </div>

        {/* Language selector */}
        <div className="flex gap-2 mb-5">
          {(['en', 'kn', 'hi'] as Lang[]).map((lang) => (
            <button
              key={lang}
              type="button"
              onClick={() => switchLanguage(lang)}
              className={`px-4 py-1.5 rounded-full text-sm font-medium border transition-colors ${
                language === lang
                  ? 'bg-primary-600 text-white border-primary-600'
                  : 'bg-white text-gray-700 border-gray-300 hover:border-primary-400'
              }`}
            >
              {lang === 'en' ? '🇬🇧 English' : lang === 'kn' ? '🇮🇳 ಕನ್ನಡ' : '🇮🇳 हिंदी'}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">

          {/* ── Title ──────────────────────────────────────────────────────── */}
          <div className="card">
            <label className="label">{s.titleLabel} <span className="text-red-500">*</span></label>
            <input
              {...register('title')}
              className="input"
              placeholder={s.titlePlaceholder}
              autoComplete="off"
            />
            {errors.title && (
              <p className="text-red-500 text-xs mt-1">{errors.title.message}</p>
            )}
          </div>

          {/* ── Description with voice ─────────────────────────────────────── */}
          <div className="card">
            <div className="flex items-center justify-between mb-1">
              <label className="label mb-0">
                {s.descLabel} <span className="text-red-500">*</span>
              </label>
              <button
                type="button"
                onClick={toggleVoice}
                className={`flex items-center gap-1.5 text-xs px-3 py-1 rounded-full border transition-colors ${
                  isRecording
                    ? 'bg-red-50 text-red-700 border-red-300 animate-pulse'
                    : 'bg-gray-50 text-gray-600 border-gray-300 hover:bg-gray-100'
                }`}
              >
                {isRecording
                  ? <><MicOff className="w-3.5 h-3.5" />{s.voiceStop}</>
                  : <><Mic className="w-3.5 h-3.5" />{s.voiceBtn}</>}
              </button>
            </div>
            <textarea
              {...register('description')}
              className="input h-32 resize-none font-normal"
              placeholder={s.descPlaceholder}
            />
            {isRecording && (
              <div className="mt-1 flex items-center gap-1.5 text-xs text-red-600">
                <span className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />
                Recording… speak clearly
              </div>
            )}
            {errors.description && (
              <p className="text-red-500 text-xs mt-1">{errors.description.message}</p>
            )}
            <div className="mt-1 text-xs text-gray-400 text-right">
              {(watch('description') ?? '').length}/2000
            </div>
          </div>

          {/* ── Category with AI suggest ───────────────────────────────────── */}
          <div className="card">
            <label className="label">{s.categoryLabel}</label>
            {suggestedCategory && (
              <div className="flex items-center justify-between mb-2 p-2 bg-blue-50 rounded-lg text-sm border border-blue-200">
                <span className="text-blue-600 text-xs">{s.aiSuggests}</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setValue('category', suggestedCategory)}
                    className="font-semibold text-blue-700 text-sm hover:underline"
                  >
                    {suggestedCategory}
                  </button>
                  <span className="text-xs text-blue-400">
                    {Math.round(suggestionConfidence * 100)}% confident
                  </span>
                </div>
              </div>
            )}
            <select {...register('category')} className="input">
              <option value="">— Let AI decide —</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          {/* ── Address ───────────────────────────────────────────────────── */}
          <div className="card space-y-2">
            <label className="label">{s.addrLabel}</label>
            <input
              {...register('address')}
              className="input"
              placeholder={s.addrPlaceholder}
            />
            <input
              {...register('ward')}
              className="input"
              placeholder={s.wardPlaceholder}
            />
          </div>

          {/* ── Geo-Tagged Photo ──────────────────────────────────────────── */}
          <div className="card">
            <h3 className="font-medium text-gray-800 mb-3 text-sm">
              {s.geoPhotoLabel}
              <span className="ml-1.5 text-xs text-gray-400 font-normal">(Recommended)</span>
            </h3>
            <GeoPhotoCapture
              onCapture={handleCapture}
              onClear={handleClearPhoto}
              previewUrl={previewUrl}
              gpsData={photoGps}
              disabled={submitLoading}
            />
          </div>

          {/* ── Contact (collapsible) ─────────────────────────────────────── */}
          <div className="card">
            <button
              type="button"
              onClick={() => setContactOpen(!contactOpen)}
              className="w-full flex items-center justify-between"
            >
              <div>
                <span className="font-medium text-gray-800 text-sm">{s.contactLabel}</span>
                <span className="ml-2 text-xs text-gray-400">{s.contactOptional}</span>
              </div>
              {contactOpen
                ? <ChevronUp className="w-4 h-4 text-gray-400" />
                : <ChevronDown className="w-4 h-4 text-gray-400" />}
            </button>
            {contactOpen && (
              <div className="mt-3 space-y-2">
                <input
                  {...register('submitter_name')}
                  className="input"
                  placeholder={s.namePlaceholder}
                />
                <input
                  {...register('submitter_email')}
                  type="email"
                  className="input"
                  placeholder={s.emailPlaceholder}
                />
                {errors.submitter_email && (
                  <p className="text-red-500 text-xs">{errors.submitter_email.message}</p>
                )}
                <input
                  {...register('submitter_phone')}
                  className="input"
                  placeholder={s.phonePlaceholder}
                />
              </div>
            )}
          </div>

          {/* ── Submit ───────────────────────────────────────────────────── */}
          <button
            type="submit"
            className="btn-primary w-full py-3.5 text-base font-semibold"
            disabled={submitLoading}
          >
            {submitLoading ? (
              <span className="flex items-center justify-center gap-2">
                <Loader2 className="w-5 h-5 animate-spin" />
                Submitting…
              </span>
            ) : (
              s.submitBtn
            )}
          </button>

          <p className="text-center text-xs text-gray-400">
            Submission is free and anonymous. AI classification takes ~2 seconds.
          </p>
        </form>
      </div>
    </div>
  )
}
