// Shared SQL fragment + row mappers so every endpoint describes a challenge the same way.

/** lifecycle derived from stored status + the database clock */
export const LIFECYCLE_SQL = `(CASE
  WHEN c.status = 'draft' THEN 'draft'
  WHEN clock_timestamp() < c.starts_at THEN 'scheduled'
  WHEN clock_timestamp() < c.closes_at THEN 'live'
  ELSE 'closed' END)`;

export const CHALLENGE_COLS = `c.id, c.title, c.topic, c.description, c.challenge_date, c.starts_at, c.closes_at,
  c.time_limit_seconds, c.max_attempts, c.question_count, c.status, c.published_at, c.created_at, c.updated_at,
  ${LIFECYCLE_SQL} AS lifecycle`;

export const publicChallenge = (r) => ({
  id: r.id,
  title: r.title,
  topic: r.topic,
  description: r.description,
  challengeDate: r.challenge_date,
  startsAt: r.starts_at.getTime(),
  closesAt: r.closes_at.getTime(),
  timeLimitSeconds: r.time_limit_seconds,
  maxAttempts: r.max_attempts,
  questionCount: r.question_count,
  lifecycle: r.lifecycle,
});
