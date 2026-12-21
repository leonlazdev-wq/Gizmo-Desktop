export function visibleMediaQuestion(question, values) {
  return Object.entries(question?.show_if || {}).every(([key, expected]) => {
    const actual = values?.[key];
    if (Array.isArray(expected)) return expected.includes(actual);
    if (expected && typeof expected === "object" && "not" in expected) return actual !== expected.not;
    return actual === expected;
  });
}

export function buildMediaAnswers(questions, values) {
  return Object.fromEntries((Array.isArray(questions) ? questions : [])
    .filter((question) => visibleMediaQuestion(question, values) && values?.[question.id] != null)
    .map((question) => [question.id, values[question.id]]));
}
