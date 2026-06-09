import os
from datetime import datetime
from typing import Dict, List, Optional
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import cm
from reportlab.lib import colors
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle,
    HRFlowable, KeepTogether
)
from reportlab.graphics.shapes import Drawing, Rect, String
from reportlab.graphics.charts.barcharts import VerticalBarChart
from reportlab.graphics import renderPDF
from app.core.config import settings

# Color palette
PRIMARY = colors.HexColor("#6366f1")      # indigo
SUCCESS = colors.HexColor("#22c55e")
WARNING = colors.HexColor("#f59e0b")
DANGER = colors.HexColor("#ef4444")
DARK = colors.HexColor("#1e293b")
GRAY = colors.HexColor("#64748b")
LIGHT = colors.HexColor("#f1f5f9")
WHITE = colors.white


def score_color(score: float) -> colors.Color:
    if score >= 75:
        return SUCCESS
    elif score >= 50:
        return WARNING
    return DANGER


def recommendation_label(rec: str) -> str:
    labels = {
        "strong_hire": "⭐ Strong Hire",
        "hire": "✓ Hire",
        "maybe": "? Consider",
        "no_hire": "✗ No Hire",
    }
    return labels.get(rec, rec)


def recommendation_color(rec: str) -> colors.Color:
    colors_map = {
        "strong_hire": SUCCESS,
        "hire": colors.HexColor("#86efac"),
        "maybe": WARNING,
        "no_hire": DANGER,
    }
    return colors_map.get(rec, GRAY)


def generate_report(
    interview_id: str,
    candidate_name: str,
    candidate_email: str,
    job_title: str,
    company_name: str,
    started_at: Optional[datetime],
    ended_at: Optional[datetime],
    duration_seconds: Optional[int],
    overall_score: float,
    technical_score: float,
    communication_score: float,
    confidence_score: float,
    topic_scores: Dict[str, float],
    ai_recommendation: str,
    ai_summary: str,
    strengths: List[str],
    weaknesses: List[str],
    detailed_feedback: Dict,
    cheat_flags: List[Dict],
    integrity_score: float,
    tab_switches: int,
    multiple_faces_count: int,
    transcript: List[Dict],
) -> str:
    """Generate PDF report and return file path."""

    os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
    output_path = os.path.join(settings.UPLOAD_DIR, f"report_{interview_id}.pdf")

    doc = SimpleDocTemplate(
        output_path,
        pagesize=A4,
        rightMargin=2*cm,
        leftMargin=2*cm,
        topMargin=2*cm,
        bottomMargin=2*cm,
    )

    styles = getSampleStyleSheet()
    story = []

    # ── Header ─────────────────────────────────────────────────────────────────
    header_data = [[
        Paragraph(f"<font size='20' color='#6366f1'><b>Interview Assessment Report</b></font>", styles["Normal"]),
        Paragraph(f"<font size='10' color='#64748b'>Generated {datetime.now().strftime('%B %d, %Y')}</font>", styles["Normal"]),
    ]]
    header_table = Table(header_data, colWidths=[13*cm, 5*cm])
    header_table.setStyle(TableStyle([
        ("ALIGN", (1, 0), (1, 0), "RIGHT"),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
    ]))
    story.append(header_table)
    story.append(HRFlowable(width="100%", thickness=2, color=PRIMARY))
    story.append(Spacer(1, 0.4*cm))

    # ── Candidate Info ─────────────────────────────────────────────────────────
    duration_str = f"{duration_seconds // 60} min" if duration_seconds else "N/A"
    info_data = [
        ["Candidate", candidate_name, "Position", job_title],
        ["Email", candidate_email, "Company", company_name],
        ["Date", started_at.strftime("%B %d, %Y") if started_at else "N/A", "Duration", duration_str],
    ]
    info_table = Table(info_data, colWidths=[3.5*cm, 5.5*cm, 3.5*cm, 5.5*cm])
    info_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (0, -1), LIGHT),
        ("BACKGROUND", (2, 0), (2, -1), LIGHT),
        ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
        ("FONTNAME", (2, 0), (2, -1), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#e2e8f0")),
        ("PADDING", (0, 0), (-1, -1), 6),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
    ]))
    story.append(info_table)
    story.append(Spacer(1, 0.6*cm))

    # ── Overall Score + Recommendation ─────────────────────────────────────────
    rec_color = recommendation_color(ai_recommendation)
    overall_color = score_color(overall_score)

    score_data = [[
        Paragraph(f"<font size='36' color='{overall_color.hexval()}'><b>{overall_score:.0f}</b></font><br/><font size='10' color='#64748b'>Overall Score</font>", styles["Normal"]),
        Paragraph(f"<font size='18' color='{rec_color.hexval()}'><b>{recommendation_label(ai_recommendation)}</b></font><br/><font size='10' color='#64748b'>AI Recommendation</font>", styles["Normal"]),
        Paragraph(f"<font size='24' color='#{int(integrity_score*2.55):02x}{int(integrity_score*1.5):02x}00'><b>{integrity_score:.0f}%</b></font><br/><font size='10' color='#64748b'>Integrity Score</font>", styles["Normal"]),
    ]]
    score_table = Table(score_data, colWidths=[6*cm, 7*cm, 5*cm])
    score_table.setStyle(TableStyle([
        ("ALIGN", (0, 0), (-1, -1), "CENTER"),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("BACKGROUND", (0, 0), (-1, -1), LIGHT),
        ("ROUNDEDCORNERS", [8, 8, 8, 8]),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#e2e8f0")),
        ("PADDING", (0, 0), (-1, -1), 16),
    ]))
    story.append(score_table)
    story.append(Spacer(1, 0.6*cm))

    # ── AI Summary ─────────────────────────────────────────────────────────────
    story.append(Paragraph("<b>Executive Summary</b>", ParagraphStyle("h2", fontSize=13, textColor=DARK, spaceAfter=6)))
    story.append(Paragraph(ai_summary, ParagraphStyle("body", fontSize=10, textColor=GRAY, leading=16)))
    story.append(Spacer(1, 0.5*cm))

    # ── Score Breakdown ────────────────────────────────────────────────────────
    story.append(Paragraph("<b>Score Breakdown</b>", ParagraphStyle("h2", fontSize=13, textColor=DARK, spaceAfter=6)))

    score_rows = [
        ["Dimension", "Score", "Rating"],
        ["Technical Knowledge", f"{technical_score:.0f}/100", _rating(technical_score)],
        ["Communication", f"{communication_score:.0f}/100", _rating(communication_score)],
        ["Confidence", f"{confidence_score:.0f}/100", _rating(confidence_score)],
    ]
    for topic, score in topic_scores.items():
        score_rows.append([f"  → {topic}", f"{score:.0f}/100", _rating(score)])

    breakdown_table = Table(score_rows, colWidths=[8*cm, 4*cm, 6*cm])
    ts = [
        ("BACKGROUND", (0, 0), (-1, 0), PRIMARY),
        ("TEXTCOLOR", (0, 0), (-1, 0), WHITE),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [WHITE, LIGHT]),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#e2e8f0")),
        ("PADDING", (0, 0), (-1, -1), 7),
        ("ALIGN", (1, 0), (2, -1), "CENTER"),
    ]
    breakdown_table.setStyle(TableStyle(ts))
    story.append(breakdown_table)
    story.append(Spacer(1, 0.6*cm))

    # ── Strengths & Weaknesses ─────────────────────────────────────────────────
    sw_data = [[
        [Paragraph("<b>✓ Strengths</b>", ParagraphStyle("h3", fontSize=11, textColor=SUCCESS))] +
        [Paragraph(f"• {s}", ParagraphStyle("item", fontSize=9, textColor=DARK, leading=14)) for s in strengths],
        [Paragraph("<b>⚠ Areas to Improve</b>", ParagraphStyle("h3", fontSize=11, textColor=WARNING))] +
        [Paragraph(f"• {w}", ParagraphStyle("item", fontSize=9, textColor=DARK, leading=14)) for w in weaknesses],
    ]]

    strengths_col = [Paragraph("<b>✓ Strengths</b>", ParagraphStyle("h3", fontSize=11, textColor=SUCCESS))]
    for s in strengths:
        strengths_col.append(Paragraph(f"• {s}", ParagraphStyle("item", fontSize=9, textColor=DARK, leading=14)))

    weakness_col = [Paragraph("<b>⚠ Areas to Improve</b>", ParagraphStyle("h3", fontSize=11, textColor=WARNING))]
    for w in weaknesses:
        weakness_col.append(Paragraph(f"• {w}", ParagraphStyle("item", fontSize=9, textColor=DARK, leading=14)))

    sw_table = Table([[strengths_col, weakness_col]], colWidths=[9*cm, 9*cm])
    sw_table.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("BACKGROUND", (0, 0), (0, 0), colors.HexColor("#f0fdf4")),
        ("BACKGROUND", (1, 0), (1, 0), colors.HexColor("#fffbeb")),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#e2e8f0")),
        ("PADDING", (0, 0), (-1, -1), 10),
        ("ROUNDEDCORNERS", [6, 6, 6, 6]),
    ]))
    story.append(sw_table)
    story.append(Spacer(1, 0.6*cm))

    # ── Detailed Feedback ──────────────────────────────────────────────────────
    if detailed_feedback:
        story.append(Paragraph("<b>Detailed Feedback</b>", ParagraphStyle("h2", fontSize=13, textColor=DARK, spaceAfter=6)))
        for dimension, feedback in detailed_feedback.items():
            story.append(Paragraph(
                f"<b>{dimension.replace('_', ' ').title()}</b>",
                ParagraphStyle("dim", fontSize=10, textColor=PRIMARY, spaceAfter=3)
            ))
            story.append(Paragraph(
                str(feedback),
                ParagraphStyle("fb", fontSize=9, textColor=GRAY, leading=14, leftIndent=10, spaceAfter=8)
            ))
        story.append(Spacer(1, 0.4*cm))

    # ── Integrity Report ───────────────────────────────────────────────────────
    story.append(Paragraph("<b>Integrity & Proctoring Report</b>", ParagraphStyle("h2", fontSize=13, textColor=DARK, spaceAfter=6)))

    integrity_data = [
        ["Integrity Score", f"{integrity_score:.0f}%", "Tab Switches", str(tab_switches)],
        ["Cheat Flags", str(len(cheat_flags)), "Multiple Faces Detected", str(multiple_faces_count)],
    ]
    integrity_table = Table(integrity_data, colWidths=[4.5*cm, 4.5*cm, 4.5*cm, 4.5*cm])
    integrity_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (0, -1), LIGHT),
        ("BACKGROUND", (2, 0), (2, -1), LIGHT),
        ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
        ("FONTNAME", (2, 0), (2, -1), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#e2e8f0")),
        ("PADDING", (0, 0), (-1, -1), 7),
        ("ALIGN", (1, 0), (1, -1), "CENTER"),
        ("ALIGN", (3, 0), (3, -1), "CENTER"),
    ]))
    story.append(integrity_table)

    if cheat_flags:
        story.append(Spacer(1, 0.3*cm))
        story.append(Paragraph("<b>Flagged Events:</b>", ParagraphStyle("h3", fontSize=10, textColor=DANGER)))
        for flag in cheat_flags[:10]:
            story.append(Paragraph(
                f"• [{flag.get('severity', 'medium').upper()}] {flag.get('flag_type', 'unknown')} — {flag.get('details', '')}",
                ParagraphStyle("flag", fontSize=8, textColor=GRAY, leading=12)
            ))

    story.append(Spacer(1, 0.6*cm))

    # ── Transcript Excerpt ─────────────────────────────────────────────────────
    if transcript:
        story.append(Paragraph("<b>Interview Transcript (Excerpt)</b>", ParagraphStyle("h2", fontSize=13, textColor=DARK, spaceAfter=6)))
        for msg in transcript[:20]:
            role = msg.get("role", "unknown")
            content = msg.get("content", "")[:300]
            color = "#6366f1" if role == "ai" else "#1e293b"
            label = "AI Interviewer" if role == "ai" else "Candidate"
            story.append(Paragraph(
                f"<font color='{color}'><b>{label}:</b></font> {content}",
                ParagraphStyle("transcript", fontSize=8, textColor=DARK, leading=13, spaceAfter=4)
            ))
        if len(transcript) > 20:
            story.append(Paragraph(
                f"<i>... {len(transcript) - 20} more messages in full transcript</i>",
                ParagraphStyle("more", fontSize=8, textColor=GRAY)
            ))

    # ── Footer ─────────────────────────────────────────────────────────────────
    story.append(Spacer(1, 1*cm))
    story.append(HRFlowable(width="100%", thickness=1, color=colors.HexColor("#e2e8f0")))
    story.append(Paragraph(
        f"<font size='8' color='#94a3b8'>This report was generated by AI Interview Platform • Interview ID: {interview_id} • Confidential</font>",
        ParagraphStyle("footer", fontSize=8, textColor=GRAY, alignment=1)
    ))

    doc.build(story)
    return output_path


def _rating(score: float) -> str:
    if score >= 85:
        return "Excellent"
    elif score >= 70:
        return "Good"
    elif score >= 55:
        return "Average"
    elif score >= 40:
        return "Below Average"
    return "Poor"
