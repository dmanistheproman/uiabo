"""Password sessions for administrator-provisioned internal staff logins."""
from typing import Annotated
from fastapi import APIRouter, Depends, Request, Response, HTTPException
from app.accounts.staff_auth import StaffAuthService, get_staff_auth_service
from app.accounts.models import StaffLoginRequest, StaffPasswordRequest, StaffSessionResponse
from app.accounts.repository import AccountRepository, get_account_repository
from app.auth.dependencies import get_current_user
from app.auth.models import AuthenticatedUser

router = APIRouter(prefix="/portal/auth", tags=["Staff sign-in"])
Service = Annotated[StaffAuthService, Depends(get_staff_auth_service)]
User = Annotated[AuthenticatedUser, Depends(get_current_user)]
Accounts = Annotated[AccountRepository, Depends(get_account_repository)]


def require_internal(user):
    if user.auth_provider != "internal_staff":
        raise HTTPException(403, detail={"error_code": "INTERNAL_STAFF_REQUIRED", "message": "This action is for an internal staff login."})


@router.post("/login", response_model=StaffSessionResponse)
def login(body: StaffLoginRequest, service: Service, response: Response, request: Request):
    response.headers["Cache-Control"] = "no-store"
    token, profile, expires_at = service.login(body.email, body.password.get_secret_value())
    request.state.authenticated_uid = profile["uid"]
    return StaffSessionResponse(token=token, profile={**profile, "allowance": None}, expires_at=expires_at)


@router.get("/session", response_model=StaffSessionResponse)
def session(user: User, accounts: Accounts, response: Response):
    require_internal(user)
    response.headers["Cache-Control"] = "no-store"
    return StaffSessionResponse(profile=accounts.get_profile(user.uid))


@router.post("/password", response_model=StaffSessionResponse)
def password(body: StaffPasswordRequest, user: User, service: Service, response: Response):
    require_internal(user)
    response.headers["Cache-Control"] = "no-store"
    token, profile, expires_at = service.change_password(user.uid, body.current_password.get_secret_value(), body.new_password.get_secret_value())
    return StaffSessionResponse(token=token, profile={**profile, "allowance": None}, expires_at=expires_at)


@router.post("/logout")
def logout(user: User, request: Request, service: Service, response: Response):
    require_internal(user)
    response.headers["Cache-Control"] = "no-store"
    service.logout(request.headers["Authorization"].split(" ", 1)[1])
    return {"status": "signed_out"}
