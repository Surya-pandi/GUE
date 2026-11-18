export function isMissingSchedulingTable(error: { code?: string; message: string } | null) {
  return !!error && ["PGRST205", "42P01"].includes(error.code || "") &&
    /institution_counselling_(weekly_hours|blocks)/.test(error.message);
}

export function isMissingHostSessionSchema(error: { code?: string; message: string } | null) {
  return !!error && ["42703", "PGRST204"].includes(error.code || "") && error.message.includes("live_ends_at");
}
