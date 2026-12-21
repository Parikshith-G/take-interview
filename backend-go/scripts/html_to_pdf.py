import sys
import base64
from weasyprint import HTML

def generate_pdf():
    try:
        html_content = sys.stdin.read()
        # pdf_bytes = HTML(string=html_content).write_pdf(presentational_hints=True)
        pdf_bytes = HTML(string=html_content).write_pdf(presentational_hints=True,zoom=1.0 )
        encoded = base64.b64encode(pdf_bytes)
        sys.stdout.buffer.write(encoded)
        sys.stdout.buffer.flush()
    except Exception as e:
        sys.stderr.write(f"Python Error: {str(e)}")
        sys.exit(1)

if __name__ == "__main__":
    generate_pdf()
