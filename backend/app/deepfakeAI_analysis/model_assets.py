"""Pinned detector asset shared by local setup and the Docker build."""
from hashlib import file_digest
from pathlib import Path
import sys

from huggingface_hub import hf_hub_download

MODEL_REVISION = "1b4d270be0590cde4320fa7503d68b44bb7ee77e"
MODEL_FILENAME = "AI Images Detector/checkpoints/checkpoint_phase2.pth"
MODEL_SHA256 = "37f31776a241b575dc034ddded7afd12014ba453ac07cbe3725f808787717f0e"


def prepare_model(directory):
    path = Path(directory) / MODEL_FILENAME
    if not path.is_file():
        hf_hub_download(repo_id="xRayon/convnext-ai-images-detector",
            filename=MODEL_FILENAME, revision=MODEL_REVISION, local_dir=directory)
    with path.open("rb") as handle:
        if file_digest(handle, "sha256").hexdigest() != MODEL_SHA256:
            raise RuntimeError("Detector checkpoint checksum did not match the pinned model.")
    return path


if __name__ == "__main__":
    prepare_model(sys.argv[1])
