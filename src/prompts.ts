const maxPromptLength = 24000;

export function promptIssue(company: string, title: string): string | null {
  if (
    [company, title].some(
      (text) => !text.trim() || text.length > maxPromptLength || text.includes("\0"),
    )
  ) {
    return "Enter 1 to 24,000 characters for each fit prompt.";
  }
  const normalize = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();
  return normalize(company) === normalize(title)
    ? "Use different instructions for company fit and title fit."
    : null;
}
