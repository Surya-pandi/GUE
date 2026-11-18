export type StudentSummaryData = { student_id: string; full_name: string; phone: string; education_level: string; district: string; year_passed: number | null; interacted_at: string };
export function StudentSummary({ student }: { student: StudentSummaryData }) {
  const details = [student.education_level, student.district, student.year_passed ? `Passed in ${student.year_passed}` : ""].filter(Boolean);
  return <div className="student-summary">
    {details.length > 0 && <p>{details.join(" · ")}</p>}
    {student.phone && <p>Phone: <a href={`tel:${student.phone}`}>{student.phone}</a></p>}
    {!details.length && !student.phone && <p>The student has not added further profile details yet.</p>}
  </div>;
}
