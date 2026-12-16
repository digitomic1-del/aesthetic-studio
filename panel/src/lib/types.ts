export type AppRow = {
  id: string; owner_id: string; name: string; slug: string; platform: string;
  api_key: string; description: string; created_at: string;
};
export type DeviceRow = {
  id: string; app_id: string; device_id: string; role: "user" | "developer";
  label: string; model: string; brand: string; os_version: string; sdk_int: number | null;
  app_version: string; build_number: string; screen: string; battery: number | null; network: string;
  is_online: boolean; is_blocked: boolean; block_message: string;
  installed_at: string; first_seen_at: string; last_seen_at: string; last_ip: string;
  metadata: Record<string, unknown>; created_at: string; updated_at: string;
};
export type CrashRow = {
  id: string; app_id: string; device_row_id: string | null; device_id: string;
  app_version: string; severity: "fatal"|"error"|"warn"|"info"; message: string; stacktrace: string;
  screen: string; context: Record<string, unknown>; resolved: boolean; created_at: string;
};
export type ReleaseRow = {
  id: string; app_id: string; version: string; build_number: number | null; apk_url: string;
  release_notes: string; force_update: boolean; is_active: boolean; min_supported_version: string;
  created_at: string; published_at: string | null;
};
export type CommandRow = {
  id: string; app_id: string; device_row_id: string | null; command_type: string;
  title: string; body: string; payload: Record<string, unknown>; status: string; created_at: string;
};

export type PcCommandRow = {
  id: string; app_id: string; device_id: string | null; device_row_id: string | null;
  command_text: string; action_type: string; status: "pending"|"running"|"completed"|"failed"|"cancelled";
  result_log: string | null; created_at: string; executed_at: string | null; updated_at: string;
};
