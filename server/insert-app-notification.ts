import { getSupabaseAdminClient } from '../lib/supabase-admin.js';

export type AppNotificationInsert = {
  recipientEmail: string;
  type: string;
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
};

/** Row for public.notifications. id is omitted so the bigint sequence assigns it. */
export function buildNotificationRecords(
  rows: AppNotificationInsert[],
  idByEmail: ReadonlyMap<string, string>,
  now = new Date().toISOString()
): Record<string, unknown>[] {
  const records: Record<string, unknown>[] = [];
  for (const row of rows) {
    const recipientEmail = row.recipientEmail.toLowerCase().trim();
    if (!recipientEmail.includes('@')) continue;
    records.push({
      user_id: idByEmail.get(recipientEmail) ?? null,
      recipient_email: recipientEmail,
      type: row.type,
      title: row.title,
      message: row.message,
      read: false,
      is_read: false,
      created_at: now,
      metadata: row.metadata ?? {},
    });
  }
  return records;
}

/** Insert in-app notifications with short-window deduplication so retries cannot spam duplicates. */
export async function insertAppNotifications(rows: AppNotificationInsert[]): Promise<void> {
  const seenBatch = new Set<string>();
  const wanted: AppNotificationInsert[] = [];
  for (const row of rows) {
    const recipientEmail = row.recipientEmail.toLowerCase().trim();
    if (!recipientEmail.includes('@')) continue;
    const dedupKey = `${recipientEmail}\0${row.title}\0${row.message}`;
    if (seenBatch.has(dedupKey)) continue;
    seenBatch.add(dedupKey);
    wanted.push({ ...row, recipientEmail });
  }
  if (!wanted.length) return;

  const supabase = getSupabaseAdminClient();
  const emails = [...new Set(wanted.map(row => row.recipientEmail))];
  const dedupSince = new Date(Date.now() - 15_000).toISOString();
  const [{ data: users, error: lookupError }, { data: recentExisting }] = await Promise.all([
    supabase.from('users').select('id, email').in('email', emails),
    supabase
      .from('notifications')
      .select('recipient_email, message')
      .in('recipient_email', emails)
      .gte('created_at', dedupSince),
  ]);
  if (lookupError) {
    console.error('notification recipient lookup failed:', lookupError.message);
  }
  const existingKeys = new Set<string>(
    (recentExisting || []).map(
      (n: { recipient_email?: string; message?: string }) =>
        `${String(n.recipient_email || '')
          .toLowerCase()
          .trim()}\0${String(n.message || '')}`
    )
  );
  const filteredWanted = wanted.filter(
    row => !existingKeys.has(`${row.recipientEmail}\0${row.message}`)
  );
  if (!filteredWanted.length) return;

  const idByEmail = new Map<string, string>();
  for (const user of users || []) {
    const email = String(user.email || '')
      .toLowerCase()
      .trim();
    if (email && user.id) idByEmail.set(email, String(user.id));
  }

  const records = buildNotificationRecords(filteredWanted, idByEmail);
  if (!records.length) return;
  const { error } = await supabase.from('notifications').insert(records);
  if (error) {
    console.error('notification insert failed:', error.message);
  }
}
