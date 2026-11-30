export async function audit(client, actorId, action, entityType, entityId, details = {}) {
  await client.query(
    'INSERT INTO gc_audit_log (actor_id, action, entity_type, entity_id, details, created_at) VALUES ($1,$2,$3,$4,$5, clock_timestamp())',
    [actorId, action, entityType, entityId, JSON.stringify(details)]);
}
