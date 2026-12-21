import io
import sys
from pypdf import PdfReader


def extract_text():
    try:
        data = sys.stdin.buffer.read()
        if not data:
            return
        links_only = "--links-only" in sys.argv
        reader = PdfReader(io.BytesIO(data))
        parts = []
        links = []
        seen = set()
        for page in reader.pages:
            if not links_only:
                txt = page.extract_text() or ""
                if txt.strip():
                    parts.append(txt.strip())
            for annot_ref in page.get("/Annots") or []:
                try:
                    annot = annot_ref.get_object()
                    action = annot.get("/A")
                    uri = action.get("/URI") if action else None
                    if uri:
                        u = str(uri).strip()
                        if u and u not in seen:
                            seen.add(u)
                            links.append(u)
                except Exception:
                    continue
        if links:
            parts.append("\n[EXTRACTED PDF HYPERLINKS]\n" + "\n".join(links))
        sys.stdout.write("\n".join(parts))
        sys.stdout.flush()
    except Exception as exc:
        sys.stderr.write(f"pypdf error: {exc}\n")
        sys.exit(1)


if __name__ == "__main__":
    extract_text()
