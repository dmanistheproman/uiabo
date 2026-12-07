from app.analyses.images import SavedImage
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict
from app.pipeline.shared.web_research import ResearchVerdict


class ImageContextClaimRequired(ValueError):
    """The input needs a claim before an evidence assessment can begin."""

    message = (
        "What does the message claim about this image? Paste its caption or "
        "describe the claim you want us to check. No check was used."
    )


ConcernLabel = Literal[
    "Low Concern",
    "Needs Caution",
    "High Concern",
    "Not Enough Information",
]


class ImageContextModel(BaseModel):
    """Base model for Check Image Context records."""

    model_config = ConfigDict(extra="forbid")


class ImageContextEvidenceLink(ImageContextModel):
    title: str
    url: str
    relationship: Literal[
        "supports",
        "contradicts",
        "context",
    ]
    summary: str
    quote: str | None = None


class ImageContextAnalysisResult(ImageContextModel):
    result_id: str

    input_type: Literal["image_context"] = "image_context"
    processing_status: Literal["completed"] = "completed"
    saved_image: SavedImage | None = None

    concern_label: ConcernLabel
    # Absent only on historical results. New verdicts use the text-check vocabulary.
    verdict: ResearchVerdict | None = None
    explanation: str
    evidence_links: list[ImageContextEvidenceLink]

    image_filename: str | None = None
    extracted_caption: str

    pipeline_version: str
    created_at: datetime


class FailedImageContextAnalysisRecord(ImageContextModel):
    result_id: str

    input_type: Literal["image_context"] = "image_context"
    processing_status: Literal["failed"] = "failed"

    error_code: str
    message: str
    retryable: bool

    pipeline_version: str
    created_at: datetime
