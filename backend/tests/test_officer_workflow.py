import asyncio

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

import app.db.session as db_session
from app.api.routes import tickets as ticket_routes
from app.core.security import hash_password
from app.db.session import Base, get_db
from app.main import app
from app.models.models import Ticket, TicketStatus, User, UserRole


@pytest.fixture
def workflow(tmp_path):
    database_url = f"sqlite+aiosqlite:///{tmp_path / 'officers.db'}"
    engine = create_async_engine(database_url, poolclass=NullPool)
    test_sessions = async_sessionmaker(engine, expire_on_commit=False)

    async def initialize():
        async with engine.begin() as connection:
            await connection.run_sync(Base.metadata.create_all)
        async with test_sessions() as session:
            admin = User(
                email="admin@example.com",
                full_name="Admin",
                hashed_password=hash_password("AdminPass123"),
                role=UserRole.admin,
            )
            other_officer = User(
                email="other@example.com",
                phone="5550100100",
                full_name="Other Officer",
                hashed_password=hash_password("OfficerPass123"),
                role=UserRole.officer,
            )
            session.add_all([admin, other_officer])
            await session.flush()
            other_officer_id = other_officer.id
            await session.commit()
            return other_officer_id

    other_officer_id = asyncio.run(initialize())

    async def override_get_db():
        async with test_sessions() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise

    app.dependency_overrides[get_db] = override_get_db
    try:
        yield TestClient(app), test_sessions, other_officer_id
    finally:
        app.dependency_overrides.clear()
        asyncio.run(engine.dispose())


def _login(client: TestClient, email: str, password: str) -> str:
    response = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200
    return response.json()["access_token"]


def test_citizen_can_register_and_sign_in(workflow):
    client, _, _ = workflow
    response = client.post(
        "/api/v1/auth/register",
        json={
            "email": "citizen@example.com",
            "full_name": "Test Citizen",
            "password": "CitizenPass123",
            "phone": "   ",
            "role": "citizen",
        },
    )
    assert response.status_code == 201
    assert response.json()["role"] == "citizen"
    assert _login(client, "citizen@example.com", "CitizenPass123")


def test_citizen_registration_reports_duplicate_phone(workflow):
    client, _, _ = workflow
    response = client.post(
        "/api/v1/auth/register",
        json={
            "email": "another.citizen@example.com",
            "full_name": "Another Citizen",
            "password": "CitizenPass123",
            "phone": "5550100100",
            "role": "citizen",
        },
    )
    assert response.status_code == 201
    assert response.json()["phone_saved"] is False
    assert _login(client, "another.citizen@example.com", "CitizenPass123")


def test_admin_can_create_officer_and_officer_sees_only_assigned_tickets(workflow):
    client, test_sessions, other_officer_id = workflow
    admin_token = _login(client, "admin@example.com", "AdminPass123")
    admin_headers = {"Authorization": f"Bearer {admin_token}"}

    created = client.post(
        "/api/v1/auth/officers",
        headers=admin_headers,
        json={
            "email": "new.officer@example.com",
            "full_name": "New Officer",
            "password": "NewOfficer123",
            "role": "officer",
        },
    )
    assert created.status_code == 201
    officer_id = created.json()["id"]
    officer_token = _login(client, "new.officer@example.com", "NewOfficer123")

    async def add_tickets():
        async with test_sessions() as session:
            own_ticket = Ticket(
                ticket_number="OFF-OWN",
                title="Assigned to this officer",
                description="This task belongs to the logged-in officer.",
                status=TicketStatus.submitted,
            )
            other_ticket = Ticket(
                ticket_number="OFF-OTHER",
                title="Assigned to another officer",
                description="This task belongs to another officer.",
                status=TicketStatus.assigned,
                assigned_officer_id=other_officer_id,
            )
            session.add_all([own_ticket, other_ticket])
            await session.flush()
            own_id = own_ticket.id
            await session.commit()
            return own_id

    own_ticket_id = asyncio.run(add_tickets())
    assignment = client.patch(
        f"/api/v1/tickets/{own_ticket_id}/assign",
        headers=admin_headers,
        json={"officer_id": officer_id},
    )
    assert assignment.status_code == 200
    assert assignment.json()["status"] == TicketStatus.assigned.value

    officer_tickets = client.get(
        "/api/v1/tickets",
        headers={"Authorization": f"Bearer {officer_token}"},
    )
    assert officer_tickets.status_code == 200
    assert [ticket["ticket_number"] for ticket in officer_tickets.json()] == ["OFF-OWN"]


def test_officer_creation_is_admin_only(workflow):
    client, _, _ = workflow
    officer_token = _login(client, "other@example.com", "OfficerPass123")
    response = client.post(
        "/api/v1/auth/officers",
        headers={"Authorization": f"Bearer {officer_token}"},
        json={
            "email": "unauthorized@example.com",
            "full_name": "Unauthorized",
            "password": "OfficerPass123",
            "role": "officer",
        },
    )
    assert response.status_code == 403


def test_ai_classification_does_not_reset_an_assigned_ticket(workflow, monkeypatch):
    _, test_sessions, officer_id = workflow

    async def add_assigned_ticket():
        async with test_sessions() as session:
            ticket = Ticket(
                ticket_number="OFF-AI",
                title="Assigned before classification",
                description="This assignment must survive AI classification.",
                status=TicketStatus.assigned,
                assigned_officer_id=officer_id,
            )
            session.add(ticket)
            await session.commit()
            return ticket.id

    ticket_id = asyncio.run(add_assigned_ticket())

    async def fake_classify(*args):
        return {
            "category": "Roads",
            "sentiment": "neutral",
            "reasoning": "Test classification",
            "priority": "High",
            "urgency_score": 70,
            "department": "Unknown department",
        }

    monkeypatch.setattr(db_session, "AsyncSessionLocal", test_sessions)
    monkeypatch.setattr(ticket_routes, "classify_complaint", fake_classify)
    monkeypatch.setattr(ticket_routes, "encode_text", lambda _: None)
    asyncio.run(
        ticket_routes._run_ai_pipeline(
            ticket_id,
            "Assigned before classification",
            "This assignment must survive AI classification.",
            "en",
            None,
            None,
            None,
            None,
        )
    )

    async def get_status():
        async with test_sessions() as session:
            ticket = await session.get(Ticket, ticket_id)
            return ticket.status

    assert asyncio.run(get_status()) == TicketStatus.assigned
