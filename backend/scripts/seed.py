"""
Seed script: creates 100 realistic fake complaints across Bangalore city.

Usage:
    cd backend
    python scripts/seed.py

Creates:
  - 5 departments
  - 1 admin, 3 officers, 10 citizens
  - 100 tickets across all categories, priorities and statuses
"""
import asyncio
import json
import random
import sys
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path

# Add backend root to path
sys.path.insert(0, str(Path(__file__).parent.parent))
os.chdir(Path(__file__).parent.parent)

from faker import Faker
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import engine, Base, AsyncSessionLocal
from app.models.models import (
    User, UserRole, Department, Ticket, TicketStatus, Priority, TicketEvent,
)
from app.core.security import hash_password
from app.services.ticket_utils import generate_ticket_number, compute_sla_deadline
from app.services.audit import log_event

fake = Faker("en_IN")

# ── Bangalore geo bounds ──────────────────────────────────────────────────────
BLR_LAT_MIN, BLR_LAT_MAX = 12.834, 13.139
BLR_LNG_MIN, BLR_LNG_MAX = 77.461, 77.754

WARDS = [
    "Koramangala", "Indiranagar", "Whitefield", "Jayanagar", "Rajajinagar",
    "Hebbal", "Electronic City", "Banashankari", "HSR Layout", "Marathahalli",
    "Bellandur", "JP Nagar", "BTM Layout", "Basavanagudi", "Yeshwanthpur",
]

DEPARTMENTS = [
    {"name": "BBMP Roads & Infrastructure", "code": "BBMP-ROADS", "sla_hours": 48},
    {"name": "BWSSB Water Supply", "code": "BWSSB", "sla_hours": 24},
    {"name": "BBMP Drainage", "code": "BBMP-DRAIN", "sla_hours": 12},
    {"name": "BESCOM Electricity", "code": "BESCOM", "sla_hours": 8},
    {"name": "BBMP Solid Waste Management", "code": "BBMP-SWM", "sla_hours": 24},
    {"name": "General Administration", "code": "GEN-ADMIN", "sla_hours": 72},
]

CATEGORY_TEMPLATES = {
    "Roads": [
        ("Large pothole on main road causing accidents", "There is a large pothole on {road} near {landmark}. It has been there for {days} days and has caused {count} accidents. Urgent repair needed."),
        ("Road cave-in near residential area", "A portion of the road near {landmark} has caved in exposing an underground drain. Very dangerous for pedestrians and two-wheelers."),
        ("Footpath encroached by vendors", "The footpath on {road} is completely blocked by {count} street vendors. Pedestrians are forced onto the busy road."),
    ],
    "Water Supply": [
        ("No water supply for {days} days", "Our area {locality} has not received any water supply for the last {days} days. Residents are buying water at high cost. Please resolve urgently."),
        ("Water pipe burst flooding street", "A major water pipe has burst on {road} near {landmark}. The road is flooded and water is being wasted. Need immediate repair."),
        ("Contaminated water supply", "The water supplied to our area {locality} has a foul smell and brownish color. Many residents are falling sick. Please test and restore clean supply."),
    ],
    "Drainage": [
        ("Drain overflow near school", "The storm drain near {landmark} has been overflowing for {days} days. Foul-smelling sewage is on the road near the school, posing health risks to children."),
        ("Blocked manhole open on main road", "An open manhole on {road} has been uncovered for {days} days. It is a death trap especially at night. Need cover replacement immediately."),
        ("Sewage flooding apartment complex", "Sewage water is flooding into our apartment complex at {locality} due to a blocked main drain. {count} families are affected. Emergency intervention needed."),
    ],
    "Electricity": [
        ("Transformer blown, entire area without power", "The transformer serving {locality} has blown up. {count} houses have been without power for {days} days. Medical equipment dependent residents at risk."),
        ("Dangerous live wire hanging low", "A live wire is hanging dangerously low on {road} near {landmark}. It almost touched a school bus. Extremely dangerous — urgent attention needed."),
        ("Street lights not working for weeks", "All {count} street lights on {road} have been non-functional for {days} weeks. The area is pitch dark at night and theft incidents have increased."),
    ],
    "Garbage": [
        ("Garbage not collected for a week", "BBMP garbage collection truck has not visited {locality} for the past {days} days. Garbage is piling up on the streets causing health issues and stray dog menace."),
        ("Illegal dumping near lake", "Unidentified people are illegally dumping construction debris and garbage near {landmark}. This is polluting the nearby lake. Need immediate removal and action."),
        ("Overflowing garbage bin near market", "The garbage bins near {landmark} market have been overflowing for {days} days. The stench is unbearable and flies are everywhere."),
    ],
    "Street Lights": [
        ("Street lights broken in dark lane", "{count} street lights are broken on the stretch from {road} to {landmark}. The area is very dark causing safety concerns especially for women."),
        ("Street light on during daytime", "The street lights at {locality} are running during daytime (since {days} days) wasting electricity. Please fix the sensor/timer."),
    ],
    "Parks": [
        ("Park equipment broken, unsafe for children", "The playground equipment in {landmark} park has broken swings and sharp metal edges. {count} children have got minor injuries. Please repair immediately."),
        ("Park taken over by encroachers", "The public park near {locality} has been partially encroached by an adjacent property. The gate is locked from inside. Citizens cannot access their public park."),
    ],
    "Public Safety": [
        ("Illegal construction blocking emergency access", "An illegal construction on {road} is completely blocking the emergency vehicle access route to {count} residential buildings. Fire brigade cannot reach in emergency."),
        ("Stray dogs attacking residents", "A pack of {count} stray dogs near {landmark} has been attacking residents. {count_small} people have been bitten in the last {days} days. Need animal control intervention."),
    ],
    "Noise": [
        ("Construction noise past 10 PM", "A construction site near {locality} is running heavy machinery past 10 PM violating noise regulations. Residents including elderly and sick people cannot sleep."),
    ],
    "Environment": [
        ("Factory discharging waste into lake", "A factory near {landmark} is discharging colored effluent into the lake. The water has turned green. All the fish are dead. Urgent action needed."),
        ("Tree fallen blocking road after storm", "A large tree has fallen on {road} blocking traffic completely. It fell last night during the storm. No one has cleared it yet."),
    ],
}

STATUS_DISTRIBUTION = [
    (TicketStatus.submitted, 0.10),
    (TicketStatus.triaged, 0.15),
    (TicketStatus.assigned, 0.15),
    (TicketStatus.in_progress, 0.20),
    (TicketStatus.resolved, 0.20),
    (TicketStatus.closed, 0.10),
    (TicketStatus.verified, 0.05),
    (TicketStatus.reopened, 0.05),
]

PRIORITY_DISTRIBUTION = [
    (Priority.critical, 0.10),
    (Priority.high, 0.30),
    (Priority.medium, 0.40),
    (Priority.low, 0.20),
]


def pick_weighted(distribution):
    r = random.random()
    cumulative = 0
    for item, weight in distribution:
        cumulative += weight
        if r < cumulative:
            return item
    return distribution[-1][0]


def fill_template(template: str) -> str:
    road = fake.street_name() + " Road"
    landmark = random.choice(["the hospital", "the school", "the temple", "the bus stop",
                               "the park", "the market", "the circle"])
    locality = random.choice(WARDS)
    days = random.randint(2, 30)
    count = random.randint(3, 50)
    count_small = random.randint(1, min(5, count))
    return template.format(
        road=road, landmark=landmark, locality=locality,
        days=days, count=count, count_small=count_small,
    )


async def seed():
    # Create tables
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with AsyncSessionLocal() as db:
        # ── Departments ────────────────────────────────────────────────────
        dept_objs = {}
        for d in DEPARTMENTS:
            from sqlalchemy import select
            existing = await db.execute(
                select(Department).where(Department.code == d["code"])
            )
            dept = existing.scalar_one_or_none()
            if not dept:
                dept = Department(**d)
                db.add(dept)
                await db.flush()
            dept_objs[d["code"]] = dept

        # ── Users ──────────────────────────────────────────────────────────
        admin_user = User(
            email="admin@bbmp.gov.in",
            full_name="Admin User",
            hashed_password=hash_password("Admin@123"),
            role=UserRole.admin,
            ward="All",
        )
        db.add(admin_user)
        await db.flush()
        print(f"  Admin: admin@bbmp.gov.in / Admin@123 (id={admin_user.id})")

        officers = []
        for i, ward in enumerate(["Koramangala", "Indiranagar", "Whitefield"]):
            o = User(
                email=f"officer{i+1}@bbmp.gov.in",
                full_name=f"Officer {fake.last_name()}",
                hashed_password=hash_password("Officer@123"),
                role=UserRole.officer,
                ward=ward,
            )
            db.add(o)
            await db.flush()
            officers.append(o)
        print(f"  Officers: officer1@bbmp.gov.in through officer3@bbmp.gov.in / Officer@123")

        citizens = []
        for i in range(10):
            c = User(
                email=fake.email(),
                full_name=fake.name(),
                hashed_password=hash_password("Citizen@123"),
                role=UserRole.citizen,
                phone=fake.phone_number()[:20],
            )
            db.add(c)
            await db.flush()
            citizens.append(c)
        print(f"  Created 10 citizen accounts")

        # ── Tickets ────────────────────────────────────────────────────────
        categories = list(CATEGORY_TEMPLATES.keys())
        all_dept_codes = list(dept_objs.keys())

        category_to_dept = {
            "Roads": "BBMP-ROADS",
            "Water Supply": "BWSSB",
            "Drainage": "BBMP-DRAIN",
            "Electricity": "BESCOM",
            "Garbage": "BBMP-SWM",
            "Street Lights": "BESCOM",
            "Parks": "BBMP-ROADS",
            "Public Safety": "GEN-ADMIN",
            "Noise": "GEN-ADMIN",
            "Environment": "GEN-ADMIN",
        }

        tickets_created = []
        now = datetime.now(timezone.utc)

        for i in range(100):
            category = random.choice(categories)
            templates = CATEGORY_TEMPLATES[category]
            title_tpl, desc_tpl = random.choice(templates)

            title = fill_template(title_tpl)
            description = fill_template(desc_tpl)

            status = pick_weighted(STATUS_DISTRIBUTION)
            priority = pick_weighted(PRIORITY_DISTRIBUTION)
            urgency_map = {"Critical": 85, "High": 65, "Medium": 45, "Low": 25}
            urgency_score = urgency_map[priority.value] + random.randint(-10, 10)

            # Bangalore-area coordinates
            lat = round(random.uniform(BLR_LAT_MIN, BLR_LAT_MAX), 6)
            lng = round(random.uniform(BLR_LNG_MIN, BLR_LNG_MAX), 6)
            ward = random.choice(WARDS)

            # Random creation date in the last 90 days
            days_ago = random.randint(0, 90)
            created_at = now - timedelta(days=days_ago, hours=random.randint(0, 23))

            dept_code = category_to_dept.get(category, "GEN-ADMIN")
            dept = dept_objs[dept_code]

            resolved_at = None
            closed_at = None
            if status in (TicketStatus.resolved, TicketStatus.closed, TicketStatus.verified):
                resolve_days = random.randint(1, days_ago) if days_ago > 1 else 0
                resolved_at = created_at + timedelta(hours=random.randint(2, resolve_days * 24 + 2))
                if status in (TicketStatus.closed, TicketStatus.verified):
                    closed_at = resolved_at + timedelta(hours=random.randint(1, 48))

            # Assign officer for in-progress and beyond
            assigned_officer_id = None
            if status not in (TicketStatus.submitted, TicketStatus.triaged):
                assigned_officer_id = random.choice(officers).id

            submitter = random.choice(citizens)
            sla_deadline = compute_sla_deadline(priority.value, dept.sla_hours)
            sla_breached = (
                sla_deadline < now and status not in (TicketStatus.resolved, TicketStatus.closed, TicketStatus.verified)
            )

            ticket = Ticket(
                ticket_number=generate_ticket_number(),
                submitter_id=submitter.id,
                submitter_name=submitter.full_name,
                submitter_email=submitter.email,
                title=title,
                description=description,
                category=category,
                address=f"{ward}, Bangalore - 560{random.randint(10, 99):03d}",
                ward=ward,
                latitude=lat,
                longitude=lng,
                gps_accuracy=round(random.uniform(5, 30), 1),
                status=status,
                priority=priority,
                urgency_score=max(0, min(100, urgency_score)),
                department_id=dept.id,
                assigned_officer_id=assigned_officer_id,
                ai_classification={
                    "category": category,
                    "department": dept.name,
                    "priority": priority.value,
                    "urgency_score": urgency_score,
                    "reasoning": f"Auto-classified as {category} with {priority.value} priority.",
                    "sentiment": random.choice(["Angry", "Frustrated", "Neutral"]),
                    "affected_estimate": f"{random.randint(10, 500)} people",
                },
                ai_sentiment=random.choice(["Angry", "Frustrated", "Neutral"]),
                affected_citizens_count=random.randint(1, 20),
                sla_deadline=sla_deadline,
                sla_breached=sla_breached,
                created_at=created_at,
                updated_at=created_at + timedelta(hours=random.randint(1, 24)),
                resolved_at=resolved_at,
                closed_at=closed_at,
            )
            db.add(ticket)
            await db.flush()
            tickets_created.append(ticket)

            # Log initial audit event
            await log_event(
                db, ticket_id=ticket.id, action="submitted",
                actor_id=submitter.id, actor_role="citizen",
                actor_name=submitter.full_name,
                new_value=TicketStatus.submitted.value,
            )

            # Additional events for non-submitted tickets
            if status != TicketStatus.submitted:
                await log_event(
                    db, ticket_id=ticket.id, action="ai_classified",
                    actor_role="system",
                    new_value=json.dumps({"category": category, "priority": priority.value}),
                )
            if assigned_officer_id:
                await log_event(
                    db, ticket_id=ticket.id, action="officer_assigned",
                    actor_id=admin_user.id, actor_role="admin",
                    actor_name=admin_user.full_name,
                    new_value=str(assigned_officer_id),
                )
            if resolved_at:
                await log_event(
                    db, ticket_id=ticket.id, action="status_changed",
                    actor_id=assigned_officer_id or admin_user.id,
                    actor_role="officer",
                    old_value=TicketStatus.in_progress.value,
                    new_value=TicketStatus.resolved.value,
                )

        print(f"  Created {len(tickets_created)} tickets")

        # Create a few duplicate links
        parent = tickets_created[0]
        for child in tickets_created[1:3]:
            if child.category == parent.category:
                child.parent_ticket_id = parent.id
                parent.affected_citizens_count += 1
                db.add(child)
                db.add(parent)

        await db.commit()
        print("\n✅ Seed complete!")
        print("   Login: admin@bbmp.gov.in / Admin@123")
        print("          officer1@bbmp.gov.in / Officer@123")


if __name__ == "__main__":
    print("Seeding database...")
    asyncio.run(seed())
