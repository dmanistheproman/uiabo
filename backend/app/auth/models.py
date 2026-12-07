"""Trusted identity from a Firebase token or a server-validated staff session."""

from pydantic import BaseModel, ConfigDict, Field
from typing import Literal


class AuthenticatedUser(BaseModel):
    """Identity fields supplied only by the backend authentication boundary."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    uid: str = Field(min_length=1)
    email: str = Field(min_length=3)
    email_verified: bool = False

    auth_time: int | None = None
    auth_provider: Literal["firebase", "internal_staff"] = Field(default="firebase", exclude=True)
