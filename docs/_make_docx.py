"""Generate the Word version of the voice-stack brief from the .txt source."""
from docx import Document
from docx.shared import Pt, RGBColor, Inches
from docx.enum.text import WD_ALIGN_PARAGRAPH
from pathlib import Path
import re

SRC = Path(__file__).parent / "Voice-Stack-Replacement-ElevenLabs.txt"
OUT = Path(__file__).parent / "Voice-Stack-Replacement-ElevenLabs.docx"

doc = Document()

# Base style
style = doc.styles['Normal']
style.font.name = 'Calibri'
style.font.size = Pt(11)

# Title page
title = doc.add_paragraph()
title.alignment = WD_ALIGN_PARAGRAPH.CENTER
run = title.add_run("HireView — Voice Stack Technical Brief")
run.bold = True
run.font.size = Pt(22)
run.font.color.rgb = RGBColor(0x1A, 0x1A, 0x2E)

sub = doc.add_paragraph()
sub.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = sub.add_run("Replacing ElevenLabs with a Zero-Cost Browser-Native Voice Pipeline")
r.italic = True
r.font.size = Pt(13)
r.font.color.rgb = RGBColor(0x55, 0x55, 0x55)

meta = doc.add_paragraph()
meta.alignment = WD_ALIGN_PARAGRAPH.CENTER
meta.add_run("\nPrepared for Engineering Manager Review\nProduct: HireView — AI Interview Platform\nDate: June 2026\nAuthor: Prateek (Engineering)\n").font.size = Pt(11)

doc.add_page_break()

# Parse the .txt sections
lines = SRC.read_text(encoding="utf-8").splitlines()
i = 0
n = len(lines)

def is_section_header(idx):
    # Pattern: ---- line, then "N. TITLE", then ---- line
    if idx + 2 >= n: return False
    return (set(lines[idx]) <= {'-'} and len(lines[idx]) > 10 and
            re.match(r'^\d+\.\s+[A-Z]', lines[idx+1] or '') and
            set(lines[idx+2]) <= {'-'} and len(lines[idx+2]) > 10)

def is_subsection(line):
    # e.g. "3.1  Text-to-Speech (the AI voice)"
    return bool(re.match(r'^\d+\.\d+\s+\S', line))

# Skip top banner
while i < n and not is_section_header(i):
    i += 1

while i < n:
    if is_section_header(i):
        title_line = lines[i+1].strip()
        # collect any continuation title lines until next blank
        j = i + 3
        extra = []
        while j < n and lines[j].strip() and not is_section_header(j) and not lines[j].startswith('---'):
            # heuristic: title continues if line is all-caps-ish without indent
            if lines[j].startswith('   '):
                break
            extra.append(lines[j].strip())
            j += 1
        full_title = title_line + (' ' + ' '.join(extra) if extra else '')
        h = doc.add_paragraph()
        run = h.add_run(full_title)
        run.bold = True
        run.font.size = Pt(16)
        run.font.color.rgb = RGBColor(0x1A, 0x1A, 0x2E)
        i = j
        continue

    line = lines[i]
    stripped = line.strip()

    if not stripped:
        i += 1
        continue

    if stripped.startswith('===') or set(stripped) <= {'-'}:
        i += 1
        continue

    if is_subsection(stripped):
        # Subsection heading: e.g. "3.1  Text-to-Speech ..."
        # Skip the underline that follows
        p = doc.add_paragraph()
        r = p.add_run(stripped)
        r.bold = True
        r.font.size = Pt(13)
        r.font.color.rgb = RGBColor(0x2A, 0x3F, 0x6A)
        i += 1
        if i < n and set(lines[i].strip()) <= {'-'} and lines[i].strip():
            i += 1
        continue

    # Code/diagram blocks (indented 3+ spaces) -> monospaced
    if line.startswith('   ') and not stripped.startswith('('):
        block_lines = []
        while i < n and (lines[i].startswith('   ') or not lines[i].strip()):
            block_lines.append(lines[i])
            i += 1
        # trim trailing blanks
        while block_lines and not block_lines[-1].strip():
            block_lines.pop()
        if block_lines:
            p = doc.add_paragraph()
            r = p.add_run('\n'.join(block_lines))
            r.font.name = 'Consolas'
            r.font.size = Pt(9)
            r.font.color.rgb = RGBColor(0x33, 0x33, 0x33)
        continue

    # Bullet-ish lines starting with markers
    if re.match(r'^\s*[\-•\(\w]\)?\s', line) and stripped[0].isupper() is False and not stripped[0].isalpha():
        pass

    # Default paragraph
    p = doc.add_paragraph(stripped)
    p.paragraph_format.space_after = Pt(4)
    i += 1

doc.save(OUT)
print(f"Wrote {OUT}")
