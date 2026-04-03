const express = require("express");
const cors = require("cors");
const { Pool } = require("pg");
const fs = require("fs");
const path = require("path");

const app = express();
app.use(cors());
app.use(express.json());

// ─── Server Configuration Store ───
const CONFIG_FILE = path.join(__dirname, "servers.json");

// Start empty — register servers manually like pgAdmin
const DEFAULT_SERVERS = [];

function loadServers() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      return JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
    }
  } catch (e) { /* ignore */ }
  return DEFAULT_SERVERS;
}

function saveServers(servers) {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(servers, null, 2));
}

let servers = loadServers();

// ─── Connection Pool Manager ───
const pools = {};

function getPool(serverId) {
  const server = servers.find((s) => s.id === serverId);
  if (!server) throw new Error("Server not found");

  const key = `${server.host}:${server.port}:${server.database}:${server.username}`;

  if (!pools[key]) {
    pools[key] = new Pool({
      host: server.host,
      port: server.port,
      database: server.database,
      user: server.username,
      password: server.password,
      max: 3,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
      statement_timeout: 30000,
    });
    pools[key].on("error", (err) => {
      console.error(`Pool error [${key}]:`, err.message);
    });
  }
  return pools[key];
}

function destroyPool(serverId) {
  const server = servers.find((s) => s.id === serverId);
  if (!server) return;
  const key = `${server.host}:${server.port}:${server.database}:${server.username}`;
  if (pools[key]) {
    pools[key].end();
    delete pools[key];
  }
}

// ─── API Routes ───

// === Server Management ===

app.get("/api/servers", (req, res) => {
  // Return servers without passwords
  res.json(servers.map((s) => ({ ...s, password: s.password ? "••••••" : "" })));
});

app.post("/api/servers", (req, res) => {
  const { name, host, port, database, username, password, group, color } = req.body;
  const id = `srv-${Date.now()}`;
  const server = { id, name, host, port: parseInt(port) || 5432, database, username, password: password || "", group: group || "Custom", color: color || "#64748b" };
  servers.push(server);
  saveServers(servers);
  res.json({ ...server, password: server.password ? "••••••" : "" });
});

app.put("/api/servers/:id", (req, res) => {
  const idx = servers.findIndex((s) => s.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "Server not found" });

  destroyPool(req.params.id);

  const updates = req.body;
  // If password is "••••••", keep the old one
  if (updates.password === "••••••") updates.password = servers[idx].password;

  servers[idx] = { ...servers[idx], ...updates };
  saveServers(servers);
  res.json({ ...servers[idx], password: servers[idx].password ? "••••••" : "" });
});

app.delete("/api/servers/:id", (req, res) => {
  destroyPool(req.params.id);
  servers = servers.filter((s) => s.id !== req.params.id);
  saveServers(servers);
  res.json({ ok: true });
});

// === Connection Test ===
app.post("/api/servers/:id/test", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const start = Date.now();
    const result = await pool.query("SELECT version(), current_database(), current_user, pg_postmaster_start_time()");
    const ms = Date.now() - start;
    const row = result.rows[0];
    res.json({
      connected: true,
      latency: ms,
      version: row.version,
      database: row.current_database,
      user: row.current_user,
      uptime: row.pg_postmaster_start_time,
    });
  } catch (err) {
    destroyPool(req.params.id);
    res.json({ connected: false, error: err.message });
  }
});

// === Execute Query ===
app.post("/api/servers/:id/query", async (req, res) => {
  try {
    const { sql } = req.body;
    if (!sql || sql.trim().length === 0) return res.status(400).json({ error: "No SQL provided" });

    // Safety: Block dangerous statements
    const upper = sql.toUpperCase().trim();
    const blocked = ["DROP DATABASE", "DROP TABLESPACE", "ALTER SYSTEM", "COPY TO PROGRAM"];
    for (const b of blocked) {
      if (upper.includes(b)) return res.status(403).json({ error: `Blocked: ${b} not allowed through this tool` });
    }

    const pool = getPool(req.params.id);
    const start = Date.now();
    const result = await pool.query(sql);
    const ms = Date.now() - start;

    res.json({
      rows: result.rows,
      rowCount: result.rowCount,
      fields: result.fields?.map((f) => ({ name: f.name, dataTypeID: f.dataTypeID })),
      duration: ms,
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// === Pre-built Monitoring Queries ===
const MONITOR_QUERIES = {
  overview: `SELECT
    (SELECT count(*) FROM pg_stat_activity WHERE backend_type = 'client backend') AS total_connections,
    (SELECT count(*) FROM pg_stat_activity WHERE state = 'active' AND backend_type = 'client backend') AS active_queries,
    (SELECT count(*) FROM pg_stat_activity WHERE state = 'idle in transaction') AS idle_in_txn,
    (SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock') AS lock_waits,
    (SELECT round(100.0 * sum(blks_hit) / NULLIF(sum(blks_hit + blks_read), 0), 2) FROM pg_stat_database) AS cache_hit_pct,
    (SELECT pg_size_pretty(pg_database_size(current_database()))) AS db_size,
    (SELECT count(*) FROM pg_stat_replication) AS replication_clients,
    (SELECT count(*) FROM pg_replication_slots WHERE NOT active) AS inactive_slots`,

  connections: `SELECT pid, usename, datname, client_addr, state,
    wait_event_type, wait_event,
    backend_type,
    CASE WHEN query_start IS NOT NULL THEN
      extract(epoch from (now() - query_start))::int || 's'
    ELSE NULL END AS query_duration,
    CASE WHEN xact_start IS NOT NULL THEN
      extract(epoch from (now() - xact_start))::int || 's'
    ELSE NULL END AS txn_duration,
    left(query, 120) AS query
FROM pg_stat_activity
WHERE backend_type = 'client backend'
ORDER BY state, query_start ASC`,

  databases: `SELECT datname,
    pg_size_pretty(pg_database_size(datname)) AS size,
    numbackends AS connections,
    xact_commit AS commits,
    xact_rollback AS rollbacks,
    blks_hit, blks_read,
    round(100.0 * blks_hit / NULLIF(blks_hit + blks_read, 0), 2) AS cache_hit_pct,
    tup_returned, tup_fetched, tup_inserted, tup_updated, tup_deleted,
    deadlocks, temp_files, temp_bytes
FROM pg_stat_database
WHERE datname NOT IN ('template0', 'template1')
ORDER BY pg_database_size(datname) DESC`,

  tables: `SELECT schemaname || '.' || relname AS table_name,
    pg_size_pretty(pg_total_relation_size(relid)) AS total_size,
    pg_size_pretty(pg_relation_size(relid)) AS table_size,
    pg_size_pretty(pg_indexes_size(relid)) AS index_size,
    n_live_tup AS live_rows,
    n_dead_tup AS dead_rows,
    round(100.0 * n_dead_tup / NULLIF(n_live_tup + n_dead_tup, 0), 1) AS bloat_pct,
    seq_scan, idx_scan,
    last_autovacuum,
    last_autoanalyze
FROM pg_stat_user_tables
ORDER BY pg_total_relation_size(relid) DESC
LIMIT 50`,

  indexes: `SELECT schemaname || '.' || relname AS table_name,
    indexrelname AS index_name,
    idx_scan AS scans,
    idx_tup_read AS tuples_read,
    idx_tup_fetch AS tuples_fetched,
    pg_size_pretty(pg_relation_size(indexrelid)) AS index_size
FROM pg_stat_user_indexes
ORDER BY idx_scan ASC
LIMIT 30`,

  locks: `SELECT blocked_locks.pid AS blocked_pid,
    blocked_activity.usename AS blocked_user,
    blocked_activity.datname,
    blocking_locks.pid AS blocking_pid,
    blocking_activity.usename AS blocking_user,
    extract(epoch from (now() - blocked_activity.query_start))::int || 's' AS wait_duration,
    left(blocked_activity.query, 100) AS blocked_query,
    left(blocking_activity.query, 100) AS blocking_query
FROM pg_catalog.pg_locks blocked_locks
JOIN pg_catalog.pg_stat_activity blocked_activity ON blocked_activity.pid = blocked_locks.pid
JOIN pg_catalog.pg_locks blocking_locks
  ON blocking_locks.locktype = blocked_locks.locktype
  AND blocking_locks.relation IS NOT DISTINCT FROM blocked_locks.relation
  AND blocking_locks.page IS NOT DISTINCT FROM blocked_locks.page
  AND blocking_locks.tuple IS NOT DISTINCT FROM blocked_locks.tuple
  AND blocking_locks.virtualxid IS NOT DISTINCT FROM blocked_locks.virtualxid
  AND blocking_locks.transactionid IS NOT DISTINCT FROM blocked_locks.transactionid
  AND blocking_locks.classid IS NOT DISTINCT FROM blocked_locks.classid
  AND blocking_locks.objid IS NOT DISTINCT FROM blocked_locks.objid
  AND blocking_locks.objsubid IS NOT DISTINCT FROM blocked_locks.objsubid
  AND blocking_locks.pid != blocked_locks.pid
JOIN pg_catalog.pg_stat_activity blocking_activity ON blocking_activity.pid = blocking_locks.pid
WHERE NOT blocked_locks.granted`,

  replication: `SELECT 'check_role' AS slot_name, 'info' AS slot_type, pg_is_in_recovery() AS active, '' AS retained_wal, CASE WHEN pg_is_in_recovery() THEN 'standby' ELSE 'primary' END AS wal_status, null AS safe_wal_size WHERE false`,

  slow_queries: `SELECT left(query, 150) AS query,
    calls, round(total_exec_time::numeric, 2) AS total_ms,
    round(mean_exec_time::numeric, 2) AS avg_ms,
    round(stddev_exec_time::numeric, 2) AS stddev_ms,
    rows,
    shared_blks_hit + shared_blks_read AS total_blocks,
    round(100.0 * shared_blks_hit / NULLIF(shared_blks_hit + shared_blks_read, 0), 1) AS cache_hit_pct
FROM pg_stat_statements
WHERE calls > 5
ORDER BY mean_exec_time DESC
LIMIT 20`,

  bloat: `SELECT schemaname || '.' || relname AS table_name,
    n_live_tup, n_dead_tup,
    round(100.0 * n_dead_tup / NULLIF(n_live_tup + n_dead_tup, 0), 1) AS bloat_pct,
    pg_size_pretty(pg_relation_size(relid)) AS table_size,
    last_autovacuum, last_autoanalyze,
    autovacuum_count, autoanalyze_count
FROM pg_stat_user_tables
WHERE n_dead_tup > 500
ORDER BY n_dead_tup DESC
LIMIT 30`,

  wal: `SELECT count(*) AS wal_files,
    pg_size_pretty(sum(size)) AS total_wal_size
FROM pg_ls_waldir()`,

  settings: `SELECT name, setting, unit, category, short_desc,
    source, boot_val, reset_val,
    CASE WHEN context = 'postmaster' THEN '⚠️ restart' ELSE '✅ reload' END AS change_method
FROM pg_settings
WHERE name IN (
  'shared_buffers', 'effective_cache_size', 'work_mem', 'maintenance_work_mem',
  'max_connections', 'max_worker_processes', 'max_parallel_workers_per_gather',
  'wal_buffers', 'checkpoint_completion_target', 'random_page_cost',
  'effective_io_concurrency', 'wal_level', 'max_wal_senders',
  'max_replication_slots', 'log_min_duration_statement',
  'idle_in_transaction_session_timeout', 'statement_timeout',
  'shared_preload_libraries', 'huge_pages'
)
ORDER BY category, name`,

  /* ═══ NEW: SSMS-inspired features ═══ */

  wait_events: `SELECT wait_event_type, wait_event, count(*) AS sessions,
    string_agg(pid::text, ', ' ORDER BY pid) AS pids
FROM pg_stat_activity
WHERE wait_event IS NOT NULL
  AND backend_type = 'client backend'
GROUP BY wait_event_type, wait_event
ORDER BY count DESC`,

  file_io: `SELECT datname,
    blks_read AS blocks_read,
    blks_hit AS blocks_hit,
    round(100.0 * blks_hit / NULLIF(blks_hit + blks_read, 0), 2) AS cache_hit_pct,
    tup_returned, tup_fetched,
    tup_inserted, tup_updated, tup_deleted,
    temp_files, pg_size_pretty(temp_bytes) AS temp_bytes,
    deadlocks, conflicts,
    blk_read_time::numeric(12,2) AS read_time_ms,
    blk_write_time::numeric(12,2) AS write_time_ms
FROM pg_stat_database
WHERE datname NOT IN ('template0', 'template1')
ORDER BY blks_read + blks_hit DESC`,

  object_browser: `SELECT
    n.nspname AS schema,
    c.relname AS name,
    CASE c.relkind
      WHEN 'r' THEN 'table'
      WHEN 'v' THEN 'view'
      WHEN 'm' THEN 'materialized_view'
      WHEN 'i' THEN 'index'
      WHEN 'S' THEN 'sequence'
      WHEN 'f' THEN 'foreign_table'
      WHEN 'p' THEN 'partitioned_table'
    END AS type,
    pg_size_pretty(pg_total_relation_size(c.oid)) AS size,
    obj_description(c.oid) AS comment
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
  AND c.relkind IN ('r', 'v', 'm', 'f', 'p', 'S')
ORDER BY n.nspname, c.relkind, c.relname`,

  functions: `SELECT n.nspname AS schema,
    p.proname AS function_name,
    pg_get_function_arguments(p.oid) AS arguments,
    pg_get_function_result(p.oid) AS return_type,
    CASE p.prokind WHEN 'f' THEN 'function' WHEN 'p' THEN 'procedure' WHEN 'a' THEN 'aggregate' WHEN 'w' THEN 'window' END AS kind,
    p.provolatile AS volatility,
    obj_description(p.oid) AS comment
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
ORDER BY n.nspname, p.proname`,

  extensions: `SELECT extname AS name, extversion AS version,
    n.nspname AS schema, obj_description(e.oid) AS comment
FROM pg_extension e
JOIN pg_namespace n ON n.oid = e.extnamespace
ORDER BY extname`,

  roles: `SELECT rolname AS role, rolsuper AS superuser, rolcreaterole AS create_role,
    rolcreatedb AS create_db, rolreplication AS replication,
    rolconnlimit AS conn_limit, rolvaliduntil AS valid_until,
    ARRAY(SELECT b.rolname FROM pg_catalog.pg_auth_members m
          JOIN pg_catalog.pg_roles b ON m.roleid = b.oid
          WHERE m.member = r.oid) AS member_of
FROM pg_roles r
WHERE rolname NOT LIKE 'pg_%'
ORDER BY rolname`,

  maintenance: `SELECT schemaname || '.' || relname AS table_name,
    n_live_tup AS live_rows, n_dead_tup AS dead_rows,
    round(100.0 * n_dead_tup / NULLIF(n_live_tup + n_dead_tup, 0), 1) AS bloat_pct,
    last_vacuum, last_autovacuum,
    last_analyze, last_autoanalyze,
    vacuum_count, autovacuum_count,
    analyze_count, autoanalyze_count,
    pg_size_pretty(pg_relation_size(relid)) AS table_size
FROM pg_stat_user_tables
ORDER BY n_dead_tup DESC
LIMIT 50`,

  backup_status: `SELECT datname,
    pg_size_pretty(pg_database_size(datname)) AS size,
    (SELECT pg_is_in_recovery()) AS is_standby,
    (SELECT pg_postmaster_start_time()) AS server_started,
    (SELECT pg_conf_load_time()) AS config_loaded,
    current_setting('data_directory') AS data_dir,
    current_setting('log_directory') AS log_dir,
    current_setting('archive_mode') AS archive_mode,
    current_setting('archive_command') AS archive_command,
    current_setting('wal_level') AS wal_level
FROM pg_database
WHERE datname NOT IN ('template0', 'template1')
ORDER BY pg_database_size(datname) DESC`,

  server_info: `SELECT
    version() AS pg_version,
    current_setting('server_version') AS version_short,
    pg_postmaster_start_time() AS started_at,
    now() - pg_postmaster_start_time() AS uptime,
    current_setting('data_directory') AS data_dir,
    current_setting('config_file') AS config_file,
    current_setting('hba_file') AS hba_file,
    pg_size_pretty(sum(pg_database_size(datname))) AS total_size,
    (SELECT count(*) FROM pg_stat_activity) AS total_connections,
    current_setting('max_connections') AS max_connections,
    current_setting('shared_buffers') AS shared_buffers,
    current_setting('work_mem') AS work_mem,
    current_setting('effective_cache_size') AS effective_cache_size,
    current_setting('wal_level') AS wal_level,
    pg_is_in_recovery() AS is_standby
FROM pg_database
WHERE datname NOT IN ('template0', 'template1')`,

  tablespace: `SELECT spcname AS name,
    pg_size_pretty(pg_tablespace_size(oid)) AS size,
    spclocation AS location,
    spcacl AS acl
FROM pg_tablespace
ORDER BY pg_tablespace_size(oid) DESC`,

  backup_inventory: `SELECT datname,
    pg_size_pretty(pg_database_size(datname)) AS size,
    pg_database_size(datname) AS size_bytes,
    datallowconn AS connectable,
    datistemplate AS is_template,
    (SELECT count(*) FROM pg_stat_user_tables WHERE datid = d.oid) AS user_tables,
    current_setting('archive_mode') AS archive_mode,
    current_setting('archive_command') AS archive_command,
    current_setting('wal_level') AS wal_level,
    current_setting('data_directory') AS data_dir,
    pg_is_in_recovery() AS is_standby,
    current_setting('max_wal_senders') AS max_wal_senders
FROM pg_database d
WHERE datname NOT IN ('template0', 'template1')
ORDER BY pg_database_size(datname) DESC`,

  fdw_servers: `SELECT s.srvname AS server_name,
    f.fdwname AS fdw_name,
    s.srvtype AS server_type,
    s.srvversion AS server_version,
    array_to_string(s.srvoptions, ', ') AS options,
    obj_description(s.oid) AS comment
FROM pg_foreign_server s
JOIN pg_foreign_data_wrapper f ON f.oid = s.srvfdw
ORDER BY f.fdwname, s.srvname`,

  fdw_tables: `SELECT ft.foreign_table_schema AS schema,
    ft.foreign_table_name AS foreign_table,
    ft.foreign_server_name AS server,
    array_to_string(array_agg(
      c.column_name || ' ' || c.data_type ||
      CASE WHEN co.option_value IS NOT NULL THEN ' → ' || co.option_name || '=' || co.option_value ELSE '' END
    ORDER BY c.ordinal_position), ', ') AS columns,
    (SELECT array_to_string(array_agg(option_name || '=' || option_value), ', ')
     FROM information_schema._pg_foreign_table_columns ftc2
     WHERE false) AS table_options
FROM information_schema.foreign_tables ft
JOIN information_schema.columns c
  ON c.table_schema = ft.foreign_table_schema AND c.table_name = ft.foreign_table_name
LEFT JOIN information_schema.column_options co
  ON co.table_schema = ft.foreign_table_schema AND co.table_name = ft.foreign_table_name AND co.column_name = c.column_name
GROUP BY ft.foreign_table_schema, ft.foreign_table_name, ft.foreign_server_name
ORDER BY ft.foreign_table_schema, ft.foreign_table_name`,

  fdw_user_mappings: `SELECT um.authorization_identifier AS local_user,
    um.foreign_server_name AS server,
    array_to_string(array_agg(umo.option_name || '=' ||
      CASE WHEN umo.option_name = 'password' THEN '******' ELSE umo.option_value END
    ), ', ') AS options
FROM information_schema.user_mappings um
LEFT JOIN information_schema.user_mapping_options umo
  ON umo.authorization_identifier = um.authorization_identifier AND umo.foreign_server_name = um.foreign_server_name
GROUP BY um.authorization_identifier, um.foreign_server_name
ORDER BY um.foreign_server_name, um.authorization_identifier`,
};

// Comprehensive Replication Dashboard — tracks both publisher and subscriber health
app.get("/api/servers/:id/monitor/replication", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const start = Date.now();
    const recovery = await pool.query(`SELECT pg_is_in_recovery() AS is_standby`);
    const isStandby = recovery.rows[0]?.is_standby;

    const result = { role: isStandby ? "standby" : "primary", isStandby };

    // ── WAL Info (both roles) ──
    if (!isStandby) {
      const wal = await pool.query(`SELECT current_setting('wal_level') AS wal_level,
        pg_current_wal_lsn()::text AS current_lsn,
        pg_walfile_name(pg_current_wal_lsn()) AS current_wal_file,
        current_setting('max_wal_senders') AS max_wal_senders,
        current_setting('max_replication_slots') AS max_replication_slots,
        pg_size_pretty((SELECT sum(size) FROM pg_ls_waldir())) AS total_wal_size,
        (SELECT count(*) FROM pg_ls_waldir())::int AS wal_file_count
      `).catch(() => ({ rows: [{}] }));
      result.wal = wal.rows[0] || {};
    } else {
      const wal = await pool.query(`SELECT current_setting('wal_level') AS wal_level,
        pg_last_wal_receive_lsn()::text AS receive_lsn,
        pg_last_wal_replay_lsn()::text AS replay_lsn,
        pg_last_xact_replay_timestamp() AS last_replay_time,
        (EXTRACT(EPOCH FROM now()) - EXTRACT(EPOCH FROM pg_last_xact_replay_timestamp()))::int AS replay_delay_sec,
        pg_size_pretty(pg_wal_lsn_diff(pg_last_wal_receive_lsn(), pg_last_wal_replay_lsn())) AS replay_lag
      `).catch(() => ({ rows: [{}] }));
      result.wal = wal.rows[0] || {};
    }

    // ── Replication Slots ──
    if (!isStandby) {
      result.slots = (await pool.query(`SELECT slot_name, slot_type, active,
        pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)) AS retained_wal,
        wal_status, confirmed_flush_lsn::text, restart_lsn::text,
        CASE WHEN active THEN '🟢 Active' ELSE '🔴 Inactive' END AS status_display
      FROM pg_replication_slots ORDER BY slot_name`).catch(() => ({ rows: [] }))).rows;
    } else {
      result.slots = (await pool.query(`SELECT slot_name, slot_type, active, wal_status, restart_lsn::text,
        CASE WHEN active THEN '🟢 Active' ELSE '🔴 Inactive' END AS status_display
      FROM pg_replication_slots ORDER BY slot_name`).catch(() => ({ rows: [] }))).rows;
    }

    // ── Streaming Replication (Primary → shows connected standbys) ──
    if (!isStandby) {
      result.streaming = (await pool.query(`SELECT client_addr::text, application_name, state, sync_state,
        sent_lsn::text, write_lsn::text, flush_lsn::text, replay_lsn::text,
        pg_size_pretty(pg_wal_lsn_diff(sent_lsn, replay_lsn)) AS replay_lag_bytes,
        COALESCE(EXTRACT(EPOCH FROM replay_lag)::int, 0) AS replay_lag_sec,
        COALESCE(EXTRACT(EPOCH FROM write_lag)::int, 0) AS write_lag_sec,
        COALESCE(EXTRACT(EPOCH FROM flush_lag)::int, 0) AS flush_lag_sec,
        backend_start
      FROM pg_stat_replication ORDER BY client_addr`).catch(() => ({ rows: [] }))).rows;
    }

    // ── WAL Receiver (Standby → connection to primary) ──
    if (isStandby) {
      result.walReceiver = (await pool.query(`SELECT status, sender_host, sender_port,
        slot_name, received_lsn::text, latest_end_lsn::text,
        EXTRACT(EPOCH FROM (now() - last_msg_receipt_time))::int AS last_msg_age_sec,
        last_msg_receipt_time, conninfo
      FROM pg_stat_wal_receiver`).catch(() => ({ rows: [] }))).rows;
    }

    // ── Publications (Primary — logical replication) ──
    result.publications = (await pool.query(`SELECT p.pubname, p.puballtables, p.pubinsert, p.pubupdate, p.pubdelete, p.pubtruncate,
      (SELECT count(*)::int FROM pg_publication_tables pt WHERE pt.pubname = p.pubname) AS table_count
    FROM pg_publication p ORDER BY p.pubname`).catch(() => ({ rows: [] }))).rows;

    // ── Published Tables ──
    if (result.publications.length > 0) {
      result.pubTables = (await pool.query(`SELECT pubname, schemaname, tablename FROM pg_publication_tables ORDER BY pubname, schemaname, tablename`).catch(() => ({ rows: [] }))).rows;
    }

    // ── Subscriptions (Subscriber side — logical replication) ──
    result.subscriptions = (await pool.query(`SELECT subname, subenabled, subslotname, subpublications,
      subconninfo
    FROM pg_subscription ORDER BY subname`).catch(() => ({ rows: [] }))).rows;

    // ── Subscription Stats (PG15+) ──
    if (result.subscriptions.length > 0) {
      result.subStats = (await pool.query(`SELECT subname, received_lsn::text, latest_end_lsn::text,
        last_msg_receipt_time, last_msg_send_time,
        EXTRACT(EPOCH FROM (now() - last_msg_receipt_time))::int AS msg_age_sec
      FROM pg_stat_subscription WHERE subname IS NOT NULL ORDER BY subname`).catch(() => ({ rows: [] }))).rows;

      // Subscription worker errors
      result.subWorkers = (await pool.query(`SELECT subname, relid::regclass::text AS table_name,
        last_error_count, last_error_message, pid,
        received_lsn::text
      FROM pg_stat_subscription_stats`).catch(() => ({ rows: [] }))).rows;
    }

    // ── Logical Replication Conflicts (PG15+) ──
    result.conflicts = (await pool.query(`SELECT datname, confl_tablespace, confl_lock, confl_snapshot, confl_bufferpin, confl_deadlock,
      confl_active_logicalslot
    FROM pg_stat_database_conflicts WHERE datname = current_database()`).catch(() => ({ rows: [] }))).rows;

    // ── Health Summary ──
    const checks = [];
    // Slot health
    const inactiveSlots = (result.slots || []).filter(s => !s.active);
    checks.push({ name: "Replication Slots", status: inactiveSlots.length === 0 ? "good" : "warning", detail: `${result.slots?.length || 0} slots, ${inactiveSlots.length} inactive`, score: inactiveSlots.length === 0 ? 10 : 5, max: 10 });

    if (!isStandby) {
      // Streaming lag
      const maxLag = Math.max(0, ...((result.streaming || []).map(s => s.replay_lag_sec || 0)));
      checks.push({ name: "Streaming Lag", status: maxLag < 5 ? "good" : maxLag < 30 ? "warning" : "critical", detail: `Max replay lag: ${maxLag}s across ${result.streaming?.length || 0} standbys`, score: maxLag < 5 ? 10 : maxLag < 30 ? 5 : 0, max: 10 });
    } else {
      // WAL receiver health
      const rcv = result.walReceiver?.[0];
      const delay = result.wal?.replay_delay_sec || 0;
      checks.push({ name: "WAL Receiver", status: rcv?.status === "streaming" ? "good" : "critical", detail: rcv ? `${rcv.status} from ${rcv.sender_host}:${rcv.sender_port}` : "No WAL receiver", score: rcv?.status === "streaming" ? 10 : 0, max: 10 });
      checks.push({ name: "Replay Delay", status: delay < 5 ? "good" : delay < 60 ? "warning" : "critical", detail: `${delay}s behind primary, lag: ${result.wal?.replay_lag || "0 bytes"}`, score: delay < 5 ? 10 : delay < 60 ? 5 : 0, max: 10 });
    }

    // Publication health
    if (result.publications.length > 0) {
      const totalPubTables = result.publications.reduce((a, p) => a + (p.table_count || 0), 0);
      checks.push({ name: "Publications", status: "good", detail: `${result.publications.length} publications, ${totalPubTables} tables`, score: 10, max: 10 });
    }

    // Subscription health
    if (result.subscriptions.length > 0) {
      const disabledSubs = result.subscriptions.filter(s => !s.subenabled);
      const errorWorkers = (result.subWorkers || []).filter(w => w.last_error_count > 0);
      checks.push({ name: "Subscriptions", status: disabledSubs.length === 0 && errorWorkers.length === 0 ? "good" : "warning", detail: `${result.subscriptions.length} subs, ${disabledSubs.length} disabled, ${errorWorkers.length} errors`, score: disabledSubs.length === 0 ? 10 : 5, max: 10 });
    }

    const totalScore = checks.reduce((a, c) => a + c.score, 0);
    const maxScore = checks.reduce((a, c) => a + c.max, 0);
    const pct = maxScore > 0 ? Math.round(totalScore / maxScore * 100) : 100;
    result.health = { checks, score: totalScore, maxScore, pct, grade: pct >= 95 ? "A+" : pct >= 85 ? "A" : pct >= 70 ? "B" : pct >= 50 ? "C" : "F" };

    // Return as DataTable-compatible rows + extra data
    const rows = [];
    rows.push({ slot_name: `⚡ ${isStandby ? "STANDBY" : "PRIMARY"} — Health: ${result.health.grade} (${pct}%)`, slot_type: "info", active: true, retained_wal: isStandby ? result.wal?.replay_lag || "0" : result.wal?.total_wal_size || "?", wal_status: result.role, safe_wal_size: null });

    for (const s of (result.slots || [])) rows.push(s);
    for (const s of (result.streaming || [])) rows.push({ slot_name: `streaming → ${s.client_addr}`, slot_type: "stream", active: true, retained_wal: s.replay_lag_bytes, wal_status: s.state, safe_wal_size: `lag: ${s.replay_lag_sec}s` });
    for (const w of (result.walReceiver || [])) rows.push({ slot_name: `receiver ← ${w.sender_host}:${w.sender_port}`, slot_type: "wal_receiver", active: w.status === "streaming", retained_wal: result.wal?.replay_lag || "0", wal_status: w.status, safe_wal_size: `delay: ${result.wal?.replay_delay_sec || 0}s` });
    for (const p of (result.publications || [])) rows.push({ slot_name: `pub: ${p.pubname}`, slot_type: "publication", active: true, retained_wal: `${p.table_count} tables`, wal_status: p.puballtables ? "all_tables" : "selective", safe_wal_size: null });
    for (const s of (result.subscriptions || [])) rows.push({ slot_name: `sub: ${s.subname}`, slot_type: "subscription", active: s.subenabled, retained_wal: (s.subpublications || []).join(","), wal_status: s.subenabled ? "enabled" : "disabled", safe_wal_size: null });

    res.json({ rows, fields: [{name:"slot_name"},{name:"slot_type"},{name:"active"},{name:"retained_wal"},{name:"wal_status"},{name:"safe_wal_size"}], duration: Date.now() - start, ...result });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

app.get("/api/servers/:id/monitor/:type", async (req, res) => {
  try {
    const sql = MONITOR_QUERIES[req.params.type];
    if (!sql) return res.status(400).json({ error: "Unknown monitor type" });

    const pool = getPool(req.params.id);
    const start = Date.now();
    const result = await pool.query(sql);
    res.json({ rows: result.rows, fields: result.fields?.map((f) => ({ name: f.name })), duration: Date.now() - start });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// === Action Endpoints (like SSMS right-click actions) ===

app.post("/api/servers/:id/action/kill", async (req, res) => {
  try {
    const { pid, terminate } = req.body;
    if (!pid) return res.status(400).json({ error: "PID required" });
    const pool = getPool(req.params.id);
    const fn = terminate ? "pg_terminate_backend" : "pg_cancel_backend";
    const result = await pool.query(`SELECT ${fn}($1) AS success`, [parseInt(pid)]);
    res.json({ success: result.rows[0].success, action: terminate ? "terminated" : "cancelled", pid });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

app.post("/api/servers/:id/action/vacuum", async (req, res) => {
  try {
    const { table, full, analyze } = req.body;
    if (!table || !/^[\w.]+$/.test(table)) return res.status(400).json({ error: "Invalid table name" });
    const opts = [full ? "FULL" : "", analyze ? "ANALYZE" : ""].filter(Boolean).join(", ");
    const sql = opts ? `VACUUM (${opts}) ${table}` : `VACUUM ${table}`;
    const pool = getPool(req.params.id);
    const start = Date.now();
    await pool.query(sql);
    res.json({ success: true, sql, duration: Date.now() - start });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

app.post("/api/servers/:id/action/analyze", async (req, res) => {
  try {
    const { table } = req.body;
    if (!table || !/^[\w.]+$/.test(table)) return res.status(400).json({ error: "Invalid table name" });
    const pool = getPool(req.params.id);
    const start = Date.now();
    await pool.query(`ANALYZE ${table}`);
    res.json({ success: true, duration: Date.now() - start });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

app.post("/api/servers/:id/action/reindex", async (req, res) => {
  try {
    const { table } = req.body;
    if (!table || !/^[\w.]+$/.test(table)) return res.status(400).json({ error: "Invalid table name" });
    const pool = getPool(req.params.id);
    const start = Date.now();
    await pool.query(`REINDEX TABLE ${table}`);
    res.json({ success: true, duration: Date.now() - start });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

app.post("/api/servers/:id/export", async (req, res) => {
  try {
    const { sql } = req.body;
    const pool = getPool(req.params.id);
    const result = await pool.query(sql);
    const cols = result.fields.map(f => f.name);
    const csv = [cols.join(","), ...result.rows.map(r => cols.map(c => {
      const v = r[c]; if (v === null) return "";
      const s = String(v);
      return s.includes(",") || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(","))].join("\n");
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", "attachment; filename=poura-dba-export.csv");
    res.send(csv);
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// === FDW Management ===

// Get detailed FDW info (servers + tables + mappings combined)
app.get("/api/servers/:id/fdw", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const [fdws, srvs, tables, mappings, tableOpts] = await Promise.all([
      pool.query(`SELECT fdwname AS name, fdwhandler::regproc AS handler, fdwvalidator::regproc AS validator, array_to_string(fdwoptions, ', ') AS options FROM pg_foreign_data_wrapper`),
      pool.query(`SELECT s.oid, s.srvname AS name, f.fdwname AS fdw, s.srvtype AS type, s.srvversion AS version, array_to_string(s.srvoptions, ', ') AS options FROM pg_foreign_server s JOIN pg_foreign_data_wrapper f ON f.oid = s.srvfdw ORDER BY s.srvname`),
      pool.query(`SELECT c.relname AS table_name, n.nspname AS schema, fs.srvname AS server,
        array_to_string(array(SELECT option_name||'='||option_value FROM pg_options_to_table(ft.ftoptions)), ', ') AS table_options,
        (SELECT json_agg(json_build_object('name', a.attname, 'type', pg_catalog.format_type(a.atttypid, a.atttypmod),
          'options', (SELECT array_to_string(array(SELECT option_name||'='||option_value FROM pg_options_to_table(ao.options)), ', ')
            FROM (SELECT attfdwoptions AS options FROM pg_attribute WHERE attrelid = c.oid AND attname = a.attname) ao)
        ) ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped) AS columns
      FROM pg_foreign_table ft
      JOIN pg_class c ON c.oid = ft.ftrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_foreign_server fs ON fs.oid = ft.ftserver
      ORDER BY n.nspname, c.relname`),
      pool.query(`SELECT um.umuser::regrole AS local_user, s.srvname AS server,
        array_to_string(array(SELECT option_name||'='|| CASE WHEN option_name='password' THEN '******' ELSE option_value END FROM pg_options_to_table(um.umoptions)), ', ') AS options
      FROM pg_user_mapping um JOIN pg_foreign_server s ON s.oid = um.umserver ORDER BY s.srvname`).catch(() => ({ rows: [] })),
      null,
    ]);
    res.json({ fdws: fdws.rows, servers: srvs.rows, tables: tables.rows, mappings: mappings.rows });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Create foreign server
app.post("/api/servers/:id/fdw/create-server", async (req, res) => {
  try {
    const { name, fdw, options } = req.body;
    if (!name || !fdw) return res.status(400).json({ error: "Name and FDW required" });
    if (!/^[\w]+$/.test(name)) return res.status(400).json({ error: "Invalid server name" });
    const pool = getPool(req.params.id);
    const optStr = options ? ` OPTIONS (${options})` : "";
    await pool.query(`CREATE SERVER IF NOT EXISTS ${name} FOREIGN DATA WRAPPER ${fdw}${optStr}`);
    res.json({ success: true });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Create user mapping
app.post("/api/servers/:id/fdw/create-mapping", async (req, res) => {
  try {
    const { localUser, server, remoteUser, remotePassword } = req.body;
    if (!server) return res.status(400).json({ error: "Server required" });
    const pool = getPool(req.params.id);
    const user = localUser || "CURRENT_USER";
    const opts = [];
    if (remoteUser) opts.push(`username '${remoteUser}'`);
    if (remotePassword) opts.push(`password '${remotePassword}'`);
    const optStr = opts.length > 0 ? ` OPTIONS (${opts.join(", ")})` : "";
    await pool.query(`CREATE USER MAPPING IF NOT EXISTS FOR ${user} SERVER ${server}${optStr}`);
    res.json({ success: true });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Create foreign table
app.post("/api/servers/:id/fdw/create-table", async (req, res) => {
  try {
    const { schema, tableName, server, columns, options } = req.body;
    if (!tableName || !server || !columns) return res.status(400).json({ error: "Table name, server, and columns required" });
    const pool = getPool(req.params.id);
    const schemaPrefix = schema ? `${schema}.` : "";
    const optStr = options ? ` OPTIONS (${options})` : "";
    const sql = `CREATE FOREIGN TABLE IF NOT EXISTS ${schemaPrefix}${tableName} (\n  ${columns}\n) SERVER ${server}${optStr}`;
    await pool.query(sql);
    res.json({ success: true, sql });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Drop foreign table
app.post("/api/servers/:id/fdw/drop-table", async (req, res) => {
  try {
    const { schema, tableName, cascade } = req.body;
    if (!tableName) return res.status(400).json({ error: "Table name required" });
    if (!/^[\w.]+$/.test(tableName)) return res.status(400).json({ error: "Invalid table name" });
    const pool = getPool(req.params.id);
    const full = schema ? `${schema}.${tableName}` : tableName;
    await pool.query(`DROP FOREIGN TABLE IF EXISTS ${full}${cascade ? " CASCADE" : ""}`);
    res.json({ success: true });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Drop foreign server
app.post("/api/servers/:id/fdw/drop-server", async (req, res) => {
  try {
    const { name, cascade } = req.body;
    if (!name || !/^[\w]+$/.test(name)) return res.status(400).json({ error: "Invalid server name" });
    const pool = getPool(req.params.id);
    await pool.query(`DROP SERVER IF EXISTS ${name}${cascade ? " CASCADE" : ""}`);
    res.json({ success: true });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// === Backup Analysis & Monitoring ===

app.get("/api/servers/:id/backup/analysis", async (req, res) => {
  try {
    const pool = getPool(req.params.id);

    // Database inventory with sizes
    const dbs = await pool.query(`SELECT datname,
      pg_database_size(datname) AS size_bytes,
      pg_size_pretty(pg_database_size(datname)) AS size
    FROM pg_database WHERE datname NOT IN ('template0','template1') ORDER BY pg_database_size(datname) DESC`);

    const totalBytes = dbs.rows.reduce((a, d) => a + parseInt(d.size_bytes), 0);

    // Backup-related settings
    const cfg = await pool.query(`SELECT name, setting FROM pg_settings WHERE name IN (
      'archive_mode','archive_command','archive_timeout','wal_level',
      'max_wal_senders','max_replication_slots','full_page_writes',
      'checkpoint_timeout','checkpoint_completion_target','data_directory',
      'log_directory','wal_keep_size'
    )`);
    const settings = {};
    cfg.rows.forEach(r => settings[r.name] = r.setting);

    // WAL info
    let walInfo = null;
    try {
      const wal = await pool.query(`SELECT count(*) AS files, pg_size_pretty(sum(size)) AS total, sum(size) AS bytes FROM pg_ls_waldir()`);
      walInfo = wal.rows[0];
    } catch(e) {}

    // Replication slots (relevant for backup/PITR)
    const slots = await pool.query(`SELECT slot_name, slot_type, active,
      pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)) AS retained,
      wal_status
    FROM pg_replication_slots`).catch(() => ({ rows: [] }));

    // Recovery/standby info
    const recovery = await pool.query(`SELECT pg_is_in_recovery() AS is_standby,
      pg_postmaster_start_time() AS server_started,
      now() - pg_postmaster_start_time() AS uptime`);

    // Generate issues and recommendations
    const issues = [];

    if (settings.archive_mode === "off") {
      issues.push({ severity: "critical", title: "Archive mode is OFF", detail: "No WAL archiving — point-in-time recovery (PITR) is NOT possible. You can only restore to the last pg_dump.", fix: "ALTER SYSTEM SET archive_mode = on; ALTER SYSTEM SET archive_command = 'cp %p /backups/wal/%f'; -- requires restart" });
    }
    if (settings.archive_command === "(disabled)" || settings.archive_command === "" || !settings.archive_command) {
      issues.push({ severity: "critical", title: "Archive command not configured", detail: "Even if archive_mode is on, WAL files aren't being saved anywhere.", fix: "ALTER SYSTEM SET archive_command = 'cp %p /backups/wal/%f'; SELECT pg_reload_conf();" });
    }
    if (!settings.wal_keep_size || settings.wal_keep_size === "0") {
      issues.push({ severity: "warning", title: "wal_keep_size is 0", detail: "WAL files may be recycled before standbys or backup tools can consume them.", fix: "ALTER SYSTEM SET wal_keep_size = '1GB'; SELECT pg_reload_conf();" });
    }

    // Size-based recommendations
    const bigDbs = dbs.rows.filter(d => parseInt(d.size_bytes) > 100 * 1024 * 1024);
    if (bigDbs.length > 0) {
      const biggest = bigDbs[0];
      const pct = Math.round(parseInt(biggest.size_bytes) / totalBytes * 100);
      if (pct > 60) {
        issues.push({ severity: "info", title: `${biggest.datname} is ${pct}% of total (${biggest.size})`, detail: "Consider backing up this database on a separate schedule or using pg_dump --compress=9 to reduce backup size.", fix: `pg_dump -Fc -Z9 -j4 ${biggest.datname} -f ${biggest.datname}.dump` });
      }
    }

    // Small/empty databases
    const tinyDbs = dbs.rows.filter(d => parseInt(d.size_bytes) < 10000);
    if (tinyDbs.length > 0) {
      issues.push({ severity: "info", title: `${tinyDbs.length} very small databases (<10KB)`, detail: `Databases: ${tinyDbs.map(d => d.datname).join(", ")}. These may be empty or test databases — consider cleanup.` });
    }

    // Generate backup script
    const backupScript = `#!/bin/bash
# ════════════════════════════════════════════════
# DBA Coworker — Auto-generated Backup Script
# Server: ${servers.find(s => s.id === req.params.id)?.name || "unknown"}
# Generated: ${new Date().toISOString()}
# Databases: ${dbs.rows.length}
# Total Size: ${(totalBytes / 1024 / 1024).toFixed(0)} MB
# ════════════════════════════════════════════════

BACKUP_DIR="/backups/pg_dumps/$(date +%Y-%m-%d)"
LOG_FILE="\${BACKUP_DIR}/backup_log_$(date +%Y-%m-%d-%H-%M-%S).log"
PG_HOST="${servers.find(s => s.id === req.params.id)?.host || "localhost"}"
PG_PORT="${servers.find(s => s.id === req.params.id)?.port || 5432}"
PG_USER="postgres"
PARALLEL_JOBS=4
RETENTION_DAYS=7

mkdir -p "\${BACKUP_DIR}"
echo "═══ Backup started at $(date) ═══" | tee "\${LOG_FILE}"
echo "Server: \${PG_HOST}:\${PG_PORT}" | tee -a "\${LOG_FILE}"

TOTAL_START=$(date +%s)
FAILED=0
SUCCEEDED=0

${dbs.rows.map(d => {
  const sizeBytes = parseInt(d.size_bytes);
  const sizeLabel = sizeBytes > 100*1024*1024 ? `# ⚠️ Large DB: ${d.size}` : `# ${d.size}`;
  const compression = sizeBytes > 50*1024*1024 ? "-Fc -Z9 -j\${PARALLEL_JOBS}" : "-Fc -Z5";
  return `
${sizeLabel}
DB_START=$(date +%s)
echo "[$(date +%H:%M:%S)] Backing up ${d.datname}..." | tee -a "\${LOG_FILE}"
if pg_dump -h "\${PG_HOST}" -p "\${PG_PORT}" -U "\${PG_USER}" ${compression} ${d.datname} -f "\${BACKUP_DIR}/${d.datname}.dump" 2>>"\${LOG_FILE}"; then
  DB_END=$(date +%s); DB_DURATION=$((DB_END - DB_START))
  SIZE=$(ls -lh "\${BACKUP_DIR}/${d.datname}.dump" | awk '{print $5}')
  echo "[$(date +%H:%M:%S)] ✅ ${d.datname} — \${SIZE} in \${DB_DURATION}s" | tee -a "\${LOG_FILE}"
  SUCCEEDED=$((SUCCEEDED + 1))
else
  echo "[$(date +%H:%M:%S)] ❌ ${d.datname} FAILED" | tee -a "\${LOG_FILE}"
  FAILED=$((FAILED + 1))
fi`;
}).join("\n")}

TOTAL_END=$(date +%s)
TOTAL_DURATION=$((TOTAL_END - TOTAL_START))
TOTAL_SIZE=$(du -sh "\${BACKUP_DIR}" | awk '{print $1}')

echo "" | tee -a "\${LOG_FILE}"
echo "═══ Backup completed at $(date) ═══" | tee -a "\${LOG_FILE}"
echo "Duration: \${TOTAL_DURATION}s | Succeeded: \${SUCCEEDED} | Failed: \${FAILED} | Size: \${TOTAL_SIZE}" | tee -a "\${LOG_FILE}"

# Cleanup old backups
echo "Cleaning up backups older than \${RETENTION_DAYS} days..." | tee -a "\${LOG_FILE}"
find "/backups/pg_dumps" -maxdepth 1 -type d -mtime +\${RETENTION_DAYS} -exec rm -rf {} \\;

# Alert on failures
if [ \${FAILED} -gt 0 ]; then
  echo "⚠️ \${FAILED} backup(s) FAILED!" | tee -a "\${LOG_FILE}"
  # Uncomment to send email alert:
  # mail -s "❌ PG Backup FAILED on \${PG_HOST}" dba@ysecit.com < "\${LOG_FILE}"
  exit 1
fi
`;

    // Cron schedule recommendation
    const cronSchedule = `# Add to crontab (crontab -e):
# Daily backup at midnight
0 0 * * * /backups/scripts/backup.sh >> /var/log/pg_backup.log 2>&1

# Optional: Hourly WAL archive check
0 * * * * /backups/scripts/check_wal_archive.sh >> /var/log/pg_wal_check.log 2>&1`;

    // Restore script
    const restoreScript = `#!/bin/bash
# ════════════════════════════════════════════════
# DBA Coworker — Restore Script
# ════════════════════════════════════════════════

DB_NAME="\${1:?Usage: restore.sh <database_name> [backup_date]}"
BACKUP_DATE="\${2:-$(date +%Y-%m-%d)}"
BACKUP_FILE="/backups/pg_dumps/\${BACKUP_DATE}/\${DB_NAME}.dump"
PG_HOST="${servers.find(s => s.id === req.params.id)?.host || "localhost"}"
PG_PORT="${servers.find(s => s.id === req.params.id)?.port || 5432}"

if [ ! -f "\${BACKUP_FILE}" ]; then
  echo "❌ Backup not found: \${BACKUP_FILE}"
  echo "Available backups:"
  ls -la /backups/pg_dumps/*/\${DB_NAME}.dump 2>/dev/null
  exit 1
fi

echo "═══ Restoring \${DB_NAME} from \${BACKUP_DATE} ═══"
echo "File: \${BACKUP_FILE} ($(ls -lh \${BACKUP_FILE} | awk '{print $5}'))"
echo ""
read -p "⚠️  This will DROP and recreate \${DB_NAME}. Continue? (yes/no): " CONFIRM
if [ "\${CONFIRM}" != "yes" ]; then echo "Cancelled."; exit 0; fi

echo "[$(date +%H:%M:%S)] Terminating connections to \${DB_NAME}..."
psql -h "\${PG_HOST}" -p "\${PG_PORT}" -U postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '\${DB_NAME}' AND pid <> pg_backend_pid();"

echo "[$(date +%H:%M:%S)] Dropping \${DB_NAME}..."
dropdb -h "\${PG_HOST}" -p "\${PG_PORT}" -U postgres --if-exists "\${DB_NAME}"

echo "[$(date +%H:%M:%S)] Creating \${DB_NAME}..."
createdb -h "\${PG_HOST}" -p "\${PG_PORT}" -U postgres "\${DB_NAME}"

echo "[$(date +%H:%M:%S)] Restoring from backup..."
pg_restore -h "\${PG_HOST}" -p "\${PG_PORT}" -U postgres -d "\${DB_NAME}" -j 4 --no-owner --no-privileges "\${BACKUP_FILE}"

echo "[$(date +%H:%M:%S)] Running ANALYZE..."
psql -h "\${PG_HOST}" -p "\${PG_PORT}" -U postgres -d "\${DB_NAME}" -c "ANALYZE;"

echo ""
echo "✅ Restore complete!"
echo "Verify: psql -h \${PG_HOST} -p \${PG_PORT} -U postgres -d \${DB_NAME} -c '\\\\dt+'"
`;

    res.json({
      databases: dbs.rows.map(d => ({
        ...d,
        pct_of_total: Math.round(parseInt(d.size_bytes) / totalBytes * 100),
        est_backup_time: Math.ceil(parseInt(d.size_bytes) / (50 * 1024 * 1024)) + "s", // ~50MB/s estimate
      })),
      totalSize: { bytes: totalBytes, pretty: (totalBytes / 1024 / 1024).toFixed(0) + " MB" },
      settings,
      walInfo,
      replicationSlots: slots.rows,
      recovery: recovery.rows[0],
      issues,
      backupScript,
      restoreScript,
      cronSchedule,
    });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Parse and analyze backup log (user pastes log content)
app.post("/api/servers/:id/backup/analyze-log", async (req, res) => {
  try {
    const { logContent } = req.body;
    if (!logContent) return res.status(400).json({ error: "No log content provided" });

    const lines = logContent.split("\n");
    const entries = [];
    let totalDuration = null;
    let overallStatus = "success";

    for (const line of lines) {
      // Match backup entries like: [00:01:02] ✅ MasterDB — 94M in 12s
      const successMatch = line.match(/\[?(\d{2}:\d{2}:\d{2})\]?\s*(?:✅|SUCCESS|OK|completed)\s*(\w+)\s*[—-]\s*(\S+)\s*in\s*(\d+)s?/i);
      const failMatch = line.match(/\[?(\d{2}:\d{2}:\d{2})\]?\s*(?:❌|FAILED|ERROR)\s*(\w+)/i);
      const pgDumpMatch = line.match(/pg_dump[:\s]+(?:dumping|backing up)\s+(?:database\s+)?["\']?(\w+)/i);
      const sizeMatch = line.match(/(\w+)\.(?:sql|dump)[^\d]*?(\d+[\d.]*\s*(?:kB|MB|GB|bytes?))/i);
      const durationMatch = line.match(/Duration:\s*(\d+)s/i);
      const errorMatch = line.match(/(?:ERROR|FATAL|pg_dump:)\s*(.+)/i);

      if (successMatch) {
        entries.push({ db: successMatch[2], status: "success", time: successMatch[1], size: successMatch[3], duration: parseInt(successMatch[4]) });
      } else if (failMatch) {
        entries.push({ db: failMatch[2], status: "failed", time: failMatch[1] });
        overallStatus = "failed";
      } else if (sizeMatch && !entries.find(e => e.db === sizeMatch[1])) {
        entries.push({ db: sizeMatch[1], status: "success", size: sizeMatch[2] });
      }
      if (durationMatch) totalDuration = parseInt(durationMatch[1]);
      if (errorMatch && !line.includes("pg_dump: last built-in")) {
        const lastEntry = entries[entries.length - 1];
        if (lastEntry) lastEntry.error = errorMatch[1];
      }
    }

    // If no structured entries found, try to parse ls -l output
    if (entries.length === 0) {
      for (const line of lines) {
        const lsMatch = line.match(/(\d+)\s+\w+\s+\d+\s+[\d:]+\s+(\w+)\.(?:sql|dump)/);
        if (lsMatch) {
          const bytes = parseInt(lsMatch[1]);
          const size = bytes > 1024*1024 ? (bytes/1024/1024).toFixed(0) + " MB" : (bytes/1024).toFixed(0) + " kB";
          entries.push({ db: lsMatch[2], status: "success", size, sizeBytes: bytes });
        }
      }
    }

    // Sort by size
    entries.sort((a, b) => (b.sizeBytes || 0) - (a.sizeBytes || 0));

    const succeeded = entries.filter(e => e.status === "success").length;
    const failed = entries.filter(e => e.status === "failed").length;
    const totalSizeBytes = entries.reduce((a, e) => a + (e.sizeBytes || 0), 0);

    res.json({
      entries,
      summary: { total: entries.length, succeeded, failed, overallStatus, totalDuration, totalSize: totalSizeBytes > 0 ? (totalSizeBytes / 1024 / 1024).toFixed(0) + " MB" : null },
      linesParsed: lines.length,
    });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// ════════════════════════════════════════════
// BACKUP MANAGER — Execute & Generate Commands
// ════════════════════════════════════════════

const { execSync, exec } = require("child_process");
const backupJobs = {}; // Track running backup jobs

// Check if pg_dump tools are available
app.get("/api/backup/tools-check", (req, res) => {
  const tools = {};
  for (const cmd of ["pg_dump", "pg_dumpall", "pg_restore", "pg_basebackup", "psql"]) {
    try {
      const ver = execSync(`${cmd} --version 2>&1`, { timeout: 5000 }).toString().trim();
      tools[cmd] = { available: true, version: ver };
    } catch(e) { tools[cmd] = { available: false }; }
  }
  res.json(tools);
});

// Generate backup command(s) for any type
app.post("/api/servers/:id/backup/generate-command", async (req, res) => {
  try {
    const { type, options } = req.body;
    const srv = servers.find(s => s.id === req.params.id);
    if (!srv) return res.status(404).json({ error: "Server not found" });

    const host = srv.host;
    const port = srv.port;
    const user = srv.username || "postgres";
    const db = options?.database || srv.database;
    const backupDir = options?.backupDir || "/var/lib/pgsql/17/backups";
    const format = options?.format || "custom"; // plain, custom, directory, tar
    const compression = options?.compression ?? 5;
    const jobs = options?.parallelJobs || 4;
    const date = "$(date +%Y-%m-%d)";
    const time = "$(date +%H-%M-%S)";

    const fmtFlag = { plain: "p", custom: "c", directory: "d", tar: "t" }[format] || "c";
    const ext = { plain: "sql", custom: "dump", directory: "", tar: "tar" }[format] || "dump";
    const connStr = `-h ${host} -p ${port} -U ${user}`;

    let commands = [];
    let description = "";
    let script = "";

    switch (type) {
      case "single_db": {
        description = `Logical backup of ${db} (${format} format)`;
        const file = ext ? `${backupDir}/${date}/${db}.${ext}` : `${backupDir}/${date}/${db}`;
        const compFlag = format !== "plain" ? ` -Z${compression}` : "";
        const jobsFlag = (format === "directory" || format === "custom") && jobs > 1 ? ` -j${jobs}` : "";
        commands = [
          `mkdir -p ${backupDir}/${date}`,
          `pg_dump ${connStr} -F${fmtFlag}${compFlag}${jobsFlag} -b -v ${db} -f "${file}" 2>&1 | tee -a "${backupDir}/${date}/backup.log"`,
        ];
        break;
      }

      case "single_db_schema": {
        description = `Schema-only backup of ${db} (DDL only, no data)`;
        commands = [
          `mkdir -p ${backupDir}/${date}`,
          `pg_dump ${connStr} -s -F${fmtFlag} ${db} -f "${backupDir}/${date}/${db}_schema.${ext}"`,
        ];
        break;
      }

      case "single_db_data": {
        description = `Data-only backup of ${db} (no DDL)`;
        commands = [
          `mkdir -p ${backupDir}/${date}`,
          `pg_dump ${connStr} -a -F${fmtFlag} ${db} -f "${backupDir}/${date}/${db}_data.${ext}"`,
        ];
        break;
      }

      case "single_db_objects": {
        // Separate files for tables, functions, views
        description = `Object-level backup of ${db} (separate files for tables, functions, views, sequences)`;
        const dir = `${backupDir}/${date}/${db}_objects`;
        commands = [
          `mkdir -p ${dir}`,
          `# Tables`,
          `pg_dump ${connStr} -Fp --section=pre-data --section=data --section=post-data -t '*' ${db} -f "${dir}/tables.sql"`,
          `# Functions and Procedures only`,
          `psql ${connStr} -d ${db} -Atc "SELECT pg_get_functiondef(oid) || ';' FROM pg_proc WHERE pronamespace = 'public'::regnamespace" > "${dir}/functions.sql"`,
          `# Views only`,
          `psql ${connStr} -d ${db} -Atc "SELECT 'CREATE OR REPLACE VIEW ' || schemaname || '.' || viewname || ' AS ' || definition FROM pg_views WHERE schemaname NOT IN ('pg_catalog','information_schema')" > "${dir}/views.sql"`,
          `# Sequences`,
          `psql ${connStr} -d ${db} -Atc "SELECT 'CREATE SEQUENCE IF NOT EXISTS ' || sequencename || ' START WITH ' || start_value || ' INCREMENT BY ' || increment_by || ' MINVALUE ' || min_value || ' MAXVALUE ' || max_value || ';' FROM pg_sequences WHERE schemaname = 'public'" > "${dir}/sequences.sql"`,
          `# Materialized Views`,
          `psql ${connStr} -d ${db} -Atc "SELECT pg_get_viewdef(c.oid, true) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind = 'm' AND n.nspname NOT IN ('pg_catalog')" > "${dir}/matviews.sql"`,
          `# Triggers`,
          `pg_dump ${connStr} -Fp -s ${db} | grep -A 5 "CREATE TRIGGER" > "${dir}/triggers.sql"`,
        ];
        break;
      }

      case "all_databases": {
        description = `Full logical backup of ALL databases`;
        const pool = getPool(req.params.id);
        const dbs = await pool.query(`SELECT datname FROM pg_database WHERE datistemplate = false ORDER BY datname`);

        script = `#!/bin/bash
# ════════════════════════════════════════════════════
# DBA Coworker — All Databases Backup Script
# Server: ${srv.name} (${host}:${port})
# Generated: ${new Date().toISOString()}
# Databases: ${dbs.rows.length}
# Format: ${format} | Compression: ${compression} | Jobs: ${jobs}
# ════════════════════════════════════════════════════

BACKUP_DIR="${backupDir}/${date}"
LOG_FILE="\${BACKUP_DIR}/backup_log_${date}-${time}.log"
PGPASSWORD="${srv.password || '<PASSWORD>'}"
export PGPASSWORD

mkdir -p "\${BACKUP_DIR}"
echo "═══ Backup started at $(date) ═══" | tee "\${LOG_FILE}"

SUCCESS=0; FAIL=0; TOTAL_SIZE=0
SCRIPT_START=$(date +%s)

${dbs.rows.map(d => `
# ─── ${d.datname} ───
echo "[$(date +%H:%M:%S)] Backing up ${d.datname}..." | tee -a "\${LOG_FILE}"
DB_START=$(date +%s)
if pg_dump ${connStr} -F${fmtFlag} -Z${compression}${jobs > 1 ? ` -j${jobs}` : ""} -b -v "${d.datname}" -f "\${BACKUP_DIR}/${d.datname}.${ext}" 2>>"\${LOG_FILE}"; then
  DB_END=$(date +%s); SIZE=$(stat -c%s "\${BACKUP_DIR}/${d.datname}.${ext}" 2>/dev/null || echo 0)
  TOTAL_SIZE=$((TOTAL_SIZE + SIZE))
  echo "[$(date +%H:%M:%S)] ✅ ${d.datname} — $(numfmt --to=iec $SIZE) in $((DB_END - DB_START))s" | tee -a "\${LOG_FILE}"
  SUCCESS=$((SUCCESS + 1))
else
  echo "[$(date +%H:%M:%S)] ❌ ${d.datname} FAILED" | tee -a "\${LOG_FILE}"
  FAIL=$((FAIL + 1))
fi`).join("\n")}

SCRIPT_END=$(date +%s)
echo "" | tee -a "\${LOG_FILE}"
echo "═══ SUMMARY ═══" | tee -a "\${LOG_FILE}"
echo "Databases: ${dbs.rows.length} | Succeeded: \${SUCCESS} | Failed: \${FAIL}" | tee -a "\${LOG_FILE}"
echo "Total Size: $(numfmt --to=iec \${TOTAL_SIZE}) | Duration: $((SCRIPT_END - SCRIPT_START))s" | tee -a "\${LOG_FILE}"

# Retention cleanup
find "${backupDir}" -maxdepth 1 -type d -mtime +7 -name "20*" -exec rm -rf {} \\;

[ \${FAIL} -gt 0 ] && exit 1 || exit 0
`;
        commands = [`# Full script generated — save as backup_all.sh and run with: bash backup_all.sh`];
        break;
      }

      case "roles_only": {
        description = `Backup all roles, users, and privileges`;
        commands = [
          `mkdir -p ${backupDir}/${date}`,
          `pg_dumpall ${connStr} --roles-only -f "${backupDir}/${date}/roles.sql"`,
          `echo "✅ Roles exported to ${backupDir}/${date}/roles.sql"`,
        ];
        break;
      }

      case "globals_only": {
        description = `Backup globals (roles + tablespaces)`;
        commands = [
          `mkdir -p ${backupDir}/${date}`,
          `pg_dumpall ${connStr} --globals-only -f "${backupDir}/${date}/globals.sql"`,
        ];
        break;
      }

      case "pg_basebackup": {
        description = `Physical backup using pg_basebackup (full cluster)`;
        commands = [
          `mkdir -p ${backupDir}/basebackup/${date}`,
          `pg_basebackup ${connStr} -D "${backupDir}/basebackup/${date}" \\`,
          `  --format=${format === "tar" ? "tar" : "plain"} \\`,
          `  --wal-method=stream \\`,
          `  --checkpoint=fast \\`,
          `  --compress=${compression} \\`,
          `  --progress \\`,
          `  --verbose \\`,
          `  --label="basebackup_${date}" \\`,
          `  2>&1 | tee "${backupDir}/basebackup/${date}/basebackup.log"`,
          ``,
          `echo "✅ Base backup completed in ${backupDir}/basebackup/${date}"`,
        ];
        break;
      }

      case "incremental": {
        description = `Incremental backup setup using pgBackRest`;
        script = `#!/bin/bash
# ════════════════════════════════════════════════════
# DBA Coworker — Incremental Backup (pgBackRest)
# ════════════════════════════════════════════════════

# --- STEP 1: Install pgBackRest ---
# RHEL/CentOS:
# sudo dnf install -y pgbackrest

# --- STEP 2: Configure /etc/pgbackrest/pgbackrest.conf ---
cat > /etc/pgbackrest/pgbackrest.conf << 'EOF'
[global]
repo1-path=/var/lib/pgbackrest
repo1-retention-full=2
repo1-retention-diff=7
repo1-cipher-type=aes-256-cbc
repo1-cipher-pass=<YOUR_ENCRYPTION_KEY>
process-max=${jobs}
compress-type=zst
compress-level=${compression}
log-level-console=info
log-level-file=detail
start-fast=y

[${srv.name.replace(/[^a-zA-Z0-9]/g, "_")}]
pg1-path=${options?.dataDir || "/var/lib/pgsql/17/data"}
pg1-host=${host}
pg1-port=${port}
pg1-user=${user}
EOF

# --- STEP 3: postgresql.conf changes ---
# Add to postgresql.conf:
# archive_mode = on
# archive_command = 'pgbackrest --stanza=${srv.name.replace(/[^a-zA-Z0-9]/g, "_")} archive-push %p'
# max_wal_senders = 5
# wal_level = replica

# --- STEP 4: Create stanza and run backups ---
pgbackrest --stanza=${srv.name.replace(/[^a-zA-Z0-9]/g, "_")} stanza-create
pgbackrest --stanza=${srv.name.replace(/[^a-zA-Z0-9]/g, "_")} check

# Full backup (run first time and weekly)
pgbackrest --stanza=${srv.name.replace(/[^a-zA-Z0-9]/g, "_")} --type=full backup

# Differential backup (daily — only changes since last full)
pgbackrest --stanza=${srv.name.replace(/[^a-zA-Z0-9]/g, "_")} --type=diff backup

# Incremental backup (hourly — only changes since last diff/full)
pgbackrest --stanza=${srv.name.replace(/[^a-zA-Z0-9]/g, "_")} --type=incr backup

# --- STEP 5: Cron schedule ---
# 0 0 * * 0   pgbackrest --stanza=${srv.name.replace(/[^a-zA-Z0-9]/g, "_")} --type=full backup    # Weekly full (Sunday)
# 0 0 * * 1-6 pgbackrest --stanza=${srv.name.replace(/[^a-zA-Z0-9]/g, "_")} --type=diff backup    # Daily diff (Mon-Sat)
# 0 * * * *   pgbackrest --stanza=${srv.name.replace(/[^a-zA-Z0-9]/g, "_")} --type=incr backup    # Hourly incremental

# --- STEP 6: Verify ---
pgbackrest --stanza=${srv.name.replace(/[^a-zA-Z0-9]/g, "_")} info
`;
        commands = ["# pgBackRest incremental setup — full script generated"];
        break;
      }

      case "pitr_setup": {
        description = `Point-in-Time Recovery (PITR) setup`;
        script = `#!/bin/bash
# ════════════════════════════════════════════════════
# DBA Coworker — PITR Setup & Recovery Guide
# Server: ${srv.name} (${host}:${port})
# ════════════════════════════════════════════════════

# ═══════════════════════════════════════════
# PART 1: ENABLE WAL ARCHIVING (on primary)
# ═══════════════════════════════════════════

# 1.1 Create archive directory
mkdir -p /var/lib/pgsql/17/wal_archive
chown postgres:postgres /var/lib/pgsql/17/wal_archive

# 1.2 Update postgresql.conf
psql ${connStr} -d postgres -c "ALTER SYSTEM SET wal_level = 'replica';"
psql ${connStr} -d postgres -c "ALTER SYSTEM SET archive_mode = 'on';"
psql ${connStr} -d postgres -c "ALTER SYSTEM SET archive_command = 'cp %p /var/lib/pgsql/17/wal_archive/%f';"
psql ${connStr} -d postgres -c "ALTER SYSTEM SET archive_timeout = '300';"  # Archive every 5 min even if WAL not full
psql ${connStr} -d postgres -c "ALTER SYSTEM SET max_wal_senders = '5';"
psql ${connStr} -d postgres -c "ALTER SYSTEM SET wal_keep_size = '2GB';"

# 1.3 RESTART REQUIRED for archive_mode
sudo systemctl restart postgresql-17
echo "✅ WAL archiving enabled. Verify with:"
psql ${connStr} -d postgres -c "SELECT name, setting FROM pg_settings WHERE name IN ('archive_mode','archive_command','wal_level');"

# ═══════════════════════════════════════════
# PART 2: TAKE BASE BACKUP (for PITR baseline)
# ═══════════════════════════════════════════

PITR_BACKUP_DIR="/var/lib/pgsql/17/backups/pitr_base"
mkdir -p "\${PITR_BACKUP_DIR}"

echo "📸 Taking base backup for PITR..."
pg_basebackup ${connStr} \\
  -D "\${PITR_BACKUP_DIR}/$(date +%Y-%m-%d)" \\
  --format=tar \\
  --gzip \\
  --wal-method=stream \\
  --checkpoint=fast \\
  --progress \\
  --verbose \\
  --label="pitr_base_$(date +%Y%m%d_%H%M%S)"

echo "✅ Base backup complete"

# ═══════════════════════════════════════════
# PART 3: PITR RECOVERY PROCEDURE
# ═══════════════════════════════════════════

# When you need to recover to a specific point in time:

# 3.1 Stop PostgreSQL
# sudo systemctl stop postgresql-17

# 3.2 Backup current data directory (safety)
# mv /var/lib/pgsql/17/data /var/lib/pgsql/17/data_old_$(date +%Y%m%d)

# 3.3 Restore base backup
# mkdir /var/lib/pgsql/17/data
# cd /var/lib/pgsql/17/data
# tar xzf /var/lib/pgsql/17/backups/pitr_base/<date>/base.tar.gz

# 3.4 Create recovery signal and configure
# touch /var/lib/pgsql/17/data/recovery.signal

# 3.5 Add to postgresql.conf (or postgresql.auto.conf):
# restore_command = 'cp /var/lib/pgsql/17/wal_archive/%f %p'
# recovery_target_time = '2026-03-09 14:30:00'    # ← YOUR TARGET TIME
# recovery_target_action = 'promote'

# Example recovery commands:
# -- Recover to specific time:
#    recovery_target_time = '2026-03-09 14:30:00+05:30'
# -- Recover to specific transaction:
#    recovery_target_xid = '12345678'
# -- Recover to named restore point:
#    recovery_target_name = 'before_migration'
# -- Recover to end of available WAL:
#    (remove recovery_target_time, just use restore_command)

# 3.6 Start PostgreSQL
# sudo systemctl start postgresql-17

# 3.7 Verify recovery
# psql ${connStr} -c "SELECT pg_is_in_recovery();"
# -- Should return 'false' after promotion

# ═══════════════════════════════════════════
# PART 4: CREATE NAMED RESTORE POINTS
# ═══════════════════════════════════════════

# Run before major changes:
# psql ${connStr} -d postgres -c "SELECT pg_create_restore_point('before_schema_migration');"
# psql ${connStr} -d postgres -c "SELECT pg_create_restore_point('before_bulk_delete');"
# psql ${connStr} -d postgres -c "SELECT pg_create_restore_point('pre_deploy_v2.1');"

# ═══════════════════════════════════════════
# PART 5: MONITORING & VERIFICATION
# ═══════════════════════════════════════════

echo ""
echo "📊 Archive Status:"
psql ${connStr} -d postgres -c "
SELECT name, setting
FROM pg_settings
WHERE name IN ('archive_mode','archive_command','archive_timeout','wal_level','wal_keep_size')
ORDER BY name;"

echo ""
echo "📂 WAL Archive Contents:"
ls -lh /var/lib/pgsql/17/wal_archive/ | tail -10

echo ""
echo "📊 Replication Slots:"
psql ${connStr} -d postgres -c "SELECT slot_name, active, pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)) AS retained FROM pg_replication_slots;"

echo ""
echo "✅ PITR Setup Complete!"
echo "Remember: Take regular base backups and verify WAL archiving is working."
`;
        commands = ["# PITR setup — full guide generated"];
        break;
      }

      case "restore": {
        const restoreDb = options?.database || "mydb";
        const restoreFile = options?.backupFile || "/backups/mydb.dump";
        const fmtRestore = options?.format || "custom";

        description = `Restore ${restoreDb} from backup`;
        if (fmtRestore === "plain") {
          commands = [
            `# Restore from plain SQL backup`,
            `psql ${connStr} -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${restoreDb}' AND pid <> pg_backend_pid();"`,
            `dropdb ${connStr} --if-exists "${restoreDb}"`,
            `createdb ${connStr} "${restoreDb}"`,
            `psql ${connStr} -d "${restoreDb}" -f "${restoreFile}"`,
            `psql ${connStr} -d "${restoreDb}" -c "ANALYZE;"`,
          ];
        } else {
          commands = [
            `# Restore from ${fmtRestore} backup`,
            `psql ${connStr} -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${restoreDb}' AND pid <> pg_backend_pid();"`,
            `dropdb ${connStr} --if-exists "${restoreDb}"`,
            `createdb ${connStr} "${restoreDb}"`,
            `pg_restore ${connStr} -d "${restoreDb}" -j${jobs} --no-owner --no-privileges -v "${restoreFile}" 2>&1 | tee restore.log`,
            `psql ${connStr} -d "${restoreDb}" -c "ANALYZE;"`,
            `echo "✅ Restore complete. Verify with: psql -d ${restoreDb} -c '\\\\dt+'"`,
          ];
        }
        break;
      }

      default:
        return res.status(400).json({ error: `Unknown backup type: ${type}` });
    }

    res.json({ type, description, commands, script: script || null, format, host, port, database: db });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Execute backup command directly (if pg_dump available)
app.post("/api/servers/:id/backup/execute", async (req, res) => {
  try {
    const { command } = req.body;
    if (!command) return res.status(400).json({ error: "No command" });

    // Safety checks
    const blocked = ["rm -rf /", "dd if=", "mkfs", "> /dev/", "shutdown", "reboot", "format c:"];
    for (const b of blocked) {
      if (command.toLowerCase().includes(b)) return res.status(403).json({ error: `Blocked: dangerous command detected` });
    }

    // Only allow pg_dump, pg_dumpall, pg_basebackup, pg_restore, psql, mkdir, echo
    const allowed = ["pg_dump", "pg_dumpall", "pg_basebackup", "pg_restore", "psql", "mkdir", "echo"];
    const firstWord = command.trim().split(/\s/)[0].replace(/^#.*/, "");
    if (firstWord && !allowed.some(a => firstWord.includes(a))) {
      return res.status(403).json({ error: `Only PostgreSQL backup tools allowed. Got: ${firstWord}` });
    }

    const start = Date.now();
    exec(command, { timeout: 3600000, maxBuffer: 50 * 1024 * 1024 }, (error, stdout, stderr) => {
      res.json({
        success: !error,
        duration: Date.now() - start,
        stdout: stdout?.substring(0, 10000) || "",
        stderr: stderr?.substring(0, 10000) || "",
        error: error?.message || null,
      });
    });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Create restore point for PITR
app.post("/api/servers/:id/backup/restore-point", async (req, res) => {
  try {
    const { name } = req.body;
    if (!name || !/^[\w_-]+$/.test(name)) return res.status(400).json({ error: "Invalid restore point name (alphanumeric, underscore, hyphen only)" });
    const pool = getPool(req.params.id);
    const r = await pool.query(`SELECT pg_create_restore_point($1) AS lsn`, [name]);
    res.json({ success: true, name, lsn: r.rows[0].lsn, timestamp: new Date().toISOString() });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// ════════════════════════════════════════════
// RCA AGENT — P1 Critical Alert Log Analyzer
// ════════════════════════════════════════════

// Parse pg_log file content and extract events
function parsePgLog(logContent, alertTime) {
  const lines = logContent.split("\n").filter(l => l.trim());
  const events = { errors: [], deadlocks: [], slow_queries: [], connections: [], checkpoints: [], warnings: [], fatals: [], panics: [], locks: [], restarts: [], vacuums: [], other: [] };
  let deadlockBlock = [];
  let inDeadlock = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const upper = line.toUpperCase();

    // Extract timestamp
    const tsMatch = line.match(/^(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})/);
    const ts = tsMatch ? tsMatch[1] : null;

    // Deadlock detection (multi-line)
    if (upper.includes("DEADLOCK DETECTED")) {
      inDeadlock = true; deadlockBlock = [line];
      continue;
    }
    if (inDeadlock) {
      deadlockBlock.push(line);
      if (upper.includes("STATEMENT:") || (i + 1 < lines.length && lines[i + 1].match(/^\d{4}-\d{2}-\d{2}/))) {
        events.deadlocks.push({ ts, text: deadlockBlock.join("\n"), severity: "critical" });
        inDeadlock = false; deadlockBlock = [];
      }
      continue;
    }

    // Categorize
    if (upper.includes("PANIC:")) events.panics.push({ ts, text: line, severity: "critical" });
    else if (upper.includes("FATAL:")) events.fatals.push({ ts, text: line, severity: "critical" });
    else if (upper.includes("ERROR:") && !upper.includes("DEADLOCK")) events.errors.push({ ts, text: line, severity: "error" });
    else if (upper.includes("WARNING:")) events.warnings.push({ ts, text: line, severity: "warning" });
    else if (upper.includes("DURATION:") && upper.includes("MS")) {
      const durMatch = line.match(/duration:\s*([\d.]+)\s*ms/i);
      if (durMatch && parseFloat(durMatch[1]) > 500) events.slow_queries.push({ ts, text: line, duration_ms: parseFloat(durMatch[1]), severity: "warning" });
    }
    else if (upper.includes("CONNECTION RECEIVED") || upper.includes("CONNECTION AUTHORIZED") || upper.includes("DISCONNECTION")) events.connections.push({ ts, text: line, severity: "info" });
    else if (upper.includes("CHECKPOINT STARTING") || upper.includes("CHECKPOINT COMPLETE")) events.checkpoints.push({ ts, text: line, severity: "info" });
    else if (upper.includes("LOCK") && (upper.includes("WAIT") || upper.includes("ACQUIRED") || upper.includes("STILL WAITING"))) events.locks.push({ ts, text: line, severity: "warning" });
    else if (upper.includes("DATABASE SYSTEM") && (upper.includes("READY") || upper.includes("SHUT DOWN") || upper.includes("STARTED"))) events.restarts.push({ ts, text: line, severity: "critical" });
    else if (upper.includes("AUTOVACUUM") && upper.includes("ELAPSED")) events.vacuums.push({ ts, text: line, severity: "info" });
  }

  // Build timeline around alert time
  let timeline = [];
  if (alertTime) {
    const alertTs = new Date(alertTime).getTime();
    const window = 10 * 60 * 1000; // ±10 minutes
    for (const [cat, evts] of Object.entries(events)) {
      for (const e of evts) {
        if (e.ts) {
          const ets = new Date(e.ts).getTime();
          if (Math.abs(ets - alertTs) < window) {
            timeline.push({ ...e, category: cat, offset_sec: Math.round((ets - alertTs) / 1000) });
          }
        }
      }
    }
    timeline.sort((a, b) => (a.offset_sec || 0) - (b.offset_sec || 0));
  }

  // Summary
  const summary = {};
  for (const [cat, evts] of Object.entries(events)) {
    if (evts.length > 0) summary[cat] = evts.length;
  }

  return { events, timeline, summary, totalLines: lines.length };
}

// Upload and parse pg_log
app.post("/api/servers/:id/rca/parse-log", (req, res) => {
  try {
    const { logContent, alertTime } = req.body;
    if (!logContent) return res.status(400).json({ error: "No log content provided" });
    const parsed = parsePgLog(logContent, alertTime);
    res.json(parsed);
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Read pg_log from server (if accessible)
app.get("/api/servers/:id/rca/server-log", async (req, res) => {
  try {
    const pool = getPool(req.params.id);

    // Get log directory
    const logDir = await pool.query(`SELECT current_setting('log_directory') AS log_dir, current_setting('data_directory') AS data_dir`);
    const dir = logDir.rows[0];

    // Get current log file
    const logFile = await pool.query(`SELECT pg_current_logfile() AS current_log`).catch(() => ({ rows: [{}] }));

    // Get log settings
    const settings = await pool.query(`SELECT name, setting FROM pg_settings WHERE name IN ('log_directory','log_filename','logging_collector','log_destination','log_min_duration_statement','log_lock_waits','log_checkpoints','log_connections','log_disconnections','log_line_prefix','csvlog')`);

    // Try to read recent log via pg_read_file (requires superuser)
    let logContent = null;
    let logError = null;
    try {
      const currentLog = logFile.rows[0]?.current_log;
      if (currentLog) {
        const content = await pool.query(`SELECT pg_read_file($1, 0, 1000000) AS content`, [currentLog]);
        logContent = content.rows[0]?.content;
      }
    } catch(e) {
      logError = `Cannot read log file: ${e.message}. Requires superuser or pg_read_server_files role.`;
    }

    res.json({ logDir: dir, currentLog: logFile.rows[0]?.current_log, settings: settings.rows, logContent, logError });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Collect server state snapshot for RCA context
app.get("/api/servers/:id/rca/state-snapshot", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const state = {};

    state.connections = (await pool.query(`SELECT state, count(*)::int AS c FROM pg_stat_activity WHERE backend_type='client backend' GROUP BY state`)).rows;
    state.locks = (await pool.query(`SELECT mode, count(*)::int AS c, count(*) FILTER (WHERE NOT granted)::int AS waiting FROM pg_locks GROUP BY mode ORDER BY c DESC`)).rows;
    state.databases = (await pool.query(`SELECT datname, deadlocks, temp_files, blks_read, blks_hit, xact_rollback, numbackends FROM pg_stat_database WHERE datname NOT IN ('template0','template1') ORDER BY deadlocks DESC`)).rows;
    state.long_queries = (await pool.query(`SELECT pid, usename, datname, state, wait_event_type, wait_event, extract(epoch from (now()-query_start))::int AS duration_sec, left(query,200) AS query FROM pg_stat_activity WHERE state != 'idle' AND backend_type='client backend' AND pid <> pg_backend_pid() ORDER BY query_start LIMIT 10`)).rows;
    state.replication = (await pool.query(`SELECT slot_name, active, wal_status, pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)) AS lag FROM pg_replication_slots`).catch(() => ({ rows: [] }))).rows;
    state.bloat = (await pool.query(`SELECT schemaname||'.'||relname AS t, n_dead_tup, n_live_tup FROM pg_stat_user_tables WHERE n_dead_tup > 10000 ORDER BY n_dead_tup DESC LIMIT 5`)).rows;
    state.settings = (await pool.query(`SELECT name, setting FROM pg_settings WHERE name IN ('max_connections','shared_buffers','work_mem','effective_cache_size','wal_level','archive_mode','log_min_duration_statement','idle_in_transaction_session_timeout','deadlock_timeout')`)).rows;

    res.json(state);
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// AI RCA Analysis — send parsed log + server state to Claude
app.post("/api/servers/:id/rca/analyze", async (req, res) => {
  try {
    const { parsedLog, serverState, alertType, alertMessage, alertTime } = req.body;

    const response = await callClaude(
`You are a senior PostgreSQL DBA performing Root Cause Analysis (RCA) on a P1 critical alert. 

Analyze the provided data and generate a comprehensive RCA report with these sections:

## 1. INCIDENT SUMMARY
- Alert type, time, database, severity
- One-line root cause statement

## 2. TIMELINE OF EVENTS
- Reconstruct what happened before, during, and after the incident
- Use timestamps from the log events

## 3. ROOT CAUSE
- Specific technical root cause with evidence from the logs
- Which queries, tables, or processes caused the issue
- Why it happened (configuration, application behavior, resource contention)

## 4. IMPACT ASSESSMENT
- Which databases/applications were affected
- Duration of impact
- Data integrity implications (if any)

## 5. IMMEDIATE ACTIONS TAKEN
- What was done to mitigate (or should be done)
- SQL commands to run

## 6. CORRECTIVE ACTIONS (Short-term)
- Configuration changes
- Specific ALTER SYSTEM commands with values
- Application-side recommendations

## 7. PREVENTIVE ACTIONS (Long-term)
- Architecture changes
- Monitoring improvements
- Process changes

## 8. EVIDENCE
- Key log entries that prove the root cause
- Server state data that supports the conclusion

Be specific — use actual data from the logs and server state. Reference actual table names, query text, PIDs, timestamps. Do NOT give generic advice.`,

      `P1 ALERT DETAILS:
Type: ${alertType || "Unknown"}
Message: ${alertMessage || "Critical alert fired"}
Time: ${alertTime || "Unknown"}

PARSED LOG ANALYSIS:
${JSON.stringify(parsedLog?.summary || {}, null, 2)}

LOG EVENTS AROUND ALERT TIME (±10 min):
${JSON.stringify(parsedLog?.timeline?.slice(0, 50) || [], null, 2)}

ERRORS (${parsedLog?.events?.errors?.length || 0}):
${(parsedLog?.events?.errors || []).slice(0, 20).map(e => e.text).join("\n")}

DEADLOCKS (${parsedLog?.events?.deadlocks?.length || 0}):
${(parsedLog?.events?.deadlocks || []).slice(0, 5).map(e => e.text).join("\n---\n")}

FATALS (${parsedLog?.events?.fatals?.length || 0}):
${(parsedLog?.events?.fatals || []).slice(0, 10).map(e => e.text).join("\n")}

SLOW QUERIES (${parsedLog?.events?.slow_queries?.length || 0}):
${(parsedLog?.events?.slow_queries || []).slice(0, 10).map(e => `${e.duration_ms}ms: ${e.text}`).join("\n")}

LOCK WAITS (${parsedLog?.events?.locks?.length || 0}):
${(parsedLog?.events?.locks || []).slice(0, 10).map(e => e.text).join("\n")}

RESTARTS (${parsedLog?.events?.restarts?.length || 0}):
${(parsedLog?.events?.restarts || []).slice(0, 5).map(e => e.text).join("\n")}

SERVER STATE SNAPSHOT:
${JSON.stringify(serverState || {}, null, 2)}`
    );

    res.json({ rca: response });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// ════════════════════════════════════════════
// PERFORMANCE PROFILER (pg_profile + Query Store style)
// ════════════════════════════════════════════

// pg_profile snapshots list
app.get("/api/servers/:id/profiler/snapshots", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    // Check if pg_profile is installed
    const ext = await pool.query(`SELECT 1 FROM pg_extension WHERE extname = 'pg_profile'`).catch(() => ({ rows: [] }));
    if (ext.rows.length === 0) return res.json({ available: false, error: "pg_profile extension not installed. Install with: CREATE EXTENSION pg_profile;" });

    const snaps = await pool.query(`SELECT snap_id, snap_time, 
      (SELECT sum(xact_commit+xact_rollback) FROM sample_stat_database WHERE sample_id = s.snap_id) AS total_xacts,
      (SELECT round(100.0*sum(blks_hit)/NULLIF(sum(blks_hit+blks_read),0),2) FROM sample_stat_database WHERE sample_id = s.snap_id) AS cache_hit_pct,
      (SELECT sum(deadlocks) FROM sample_stat_database WHERE sample_id = s.snap_id) AS deadlocks
    FROM samples s ORDER BY snap_id DESC LIMIT 50`).catch(async () => {
      // Try alternate table names (pg_profile v4 vs v0.3)
      return pool.query(`SELECT snap_id, snap_time FROM snapshots ORDER BY snap_id DESC LIMIT 50`).catch(() => ({ rows: [] }));
    });

    res.json({ available: true, snapshots: snaps.rows });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// pg_profile report between two snapshots
app.get("/api/servers/:id/profiler/report", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const { start, end } = req.query;
    if (!start || !end) return res.status(400).json({ error: "start and end snapshot IDs required" });

    // Try to get HTML report
    let report;
    try {
      report = await pool.query(`SELECT get_report($1::int, $2::int)`, [start, end]);
    } catch(e) {
      // Try with server name
      try { report = await pool.query(`SELECT get_report(1, $1::int, $2::int)`, [start, end]); } catch(e2) {
        return res.json({ error: `Cannot generate report: ${e2.message}. Ensure pg_profile is configured.` });
      }
    }
    res.json({ html: report.rows[0]?.get_report || "" });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Top SQL from pg_stat_statements (works without pg_profile)
app.get("/api/servers/:id/profiler/top-sql", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const sort = req.query.sort || "total_exec_time";

    const topSql = await pool.query(`SELECT
      queryid, left(query, 300) AS query, calls,
      round(total_exec_time::numeric, 2) AS total_time_ms,
      round(mean_exec_time::numeric, 2) AS avg_ms,
      round(min_exec_time::numeric, 2) AS min_ms,
      round(max_exec_time::numeric, 2) AS max_ms,
      round(stddev_exec_time::numeric, 2) AS stddev_ms,
      rows, shared_blks_hit, shared_blks_read,
      shared_blks_dirtied, shared_blks_written,
      temp_blks_read, temp_blks_written,
      round(100.0 * shared_blks_hit / NULLIF(shared_blks_hit + shared_blks_read, 0), 1) AS cache_hit_pct,
      round((total_exec_time / NULLIF(sum(total_exec_time) OVER(), 0) * 100)::numeric, 2) AS pct_total_time,
      round((calls::numeric / NULLIF(extract(epoch from (now() - pg_postmaster_start_time())), 0))::numeric, 4) AS calls_per_sec,
      round((shared_blks_hit + shared_blks_read)::numeric / NULLIF(calls, 0), 0) AS blks_per_call
    FROM pg_stat_statements WHERE calls > 2 AND query NOT LIKE '%pg_stat_statements%'
    ORDER BY ${sort === "calls" ? "calls" : sort === "mean_exec_time" ? "mean_exec_time" : sort === "shared_blks_read" ? "shared_blks_read" : sort === "temp_blks_written" ? "temp_blks_written" : "total_exec_time"} DESC
    LIMIT 30`);

    // Stats summary
    const stats = await pool.query(`SELECT count(*) AS queries, sum(calls) AS total_calls,
      round(sum(total_exec_time)::numeric/1000, 1) AS total_time_sec,
      round(avg(mean_exec_time)::numeric, 2) AS avg_latency_ms,
      sum(shared_blks_read) AS total_blks_read, sum(temp_blks_written) AS total_temp_written
    FROM pg_stat_statements WHERE calls > 0`);

    res.json({ queries: topSql.rows, stats: stats.rows[0] });
  } catch (err) { res.status(400).json({ error: `pg_stat_statements not available: ${err.message}` }); }
});

// Wait event sampling (works without pg_wait_sampling)
app.get("/api/servers/:id/profiler/waits", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const results = {};

    // Check pg_wait_sampling
    const hasPWS = await pool.query(`SELECT 1 FROM pg_extension WHERE extname = 'pg_wait_sampling'`).catch(() => ({ rows: [] }));
    results.pg_wait_sampling = hasPWS.rows.length > 0;

    if (hasPWS.rows.length > 0) {
      results.profile = (await pool.query(`SELECT event_type, event, queryid, count FROM pg_wait_sampling_profile ORDER BY count DESC LIMIT 30`).catch(() => ({ rows: [] }))).rows;
    }

    // Always available: current wait events from pg_stat_activity
    results.current = (await pool.query(`SELECT
      COALESCE(wait_event_type, 'CPU') AS wait_type,
      COALESCE(wait_event, 'Running') AS wait_event,
      count(*) AS sessions,
      string_agg(DISTINCT usename, ', ') AS users,
      string_agg(DISTINCT datname, ', ') AS databases,
      sum(CASE WHEN state = 'active' THEN 1 ELSE 0 END) AS active,
      sum(CASE WHEN state = 'idle in transaction' THEN 1 ELSE 0 END) AS idle_txn
    FROM pg_stat_activity WHERE backend_type = 'client backend' AND pid <> pg_backend_pid()
    GROUP BY wait_event_type, wait_event ORDER BY count DESC`)).rows;

    // Table I/O stats (like MSSQL file I/O)
    results.table_io = (await pool.query(`SELECT schemaname || '.' || relname AS table_name,
      heap_blks_read, heap_blks_hit,
      round(100.0 * heap_blks_hit / NULLIF(heap_blks_hit + heap_blks_read, 0), 1) AS hit_pct,
      idx_blks_read, idx_blks_hit,
      toast_blks_read, toast_blks_hit
    FROM pg_statio_user_tables WHERE heap_blks_read + heap_blks_hit > 100
    ORDER BY heap_blks_read DESC LIMIT 20`)).rows;

    res.json(results);
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Table bloat & vacuum tracking (pg_profile strength)
app.get("/api/servers/:id/profiler/bloat-tracking", async (req, res) => {
  try {
    const pool = getPool(req.params.id);

    const bloat = await pool.query(`SELECT schemaname || '.' || relname AS table_name,
      n_live_tup AS live_rows, n_dead_tup AS dead_rows,
      CASE WHEN n_live_tup > 0 THEN round(100.0 * n_dead_tup / n_live_tup, 1) ELSE 0 END AS bloat_pct,
      pg_size_pretty(pg_total_relation_size(relid)) AS total_size,
      pg_total_relation_size(relid) AS size_bytes,
      last_vacuum, last_autovacuum, last_analyze, last_autoanalyze,
      vacuum_count, autovacuum_count, analyze_count, autoanalyze_count,
      n_mod_since_analyze AS mods_since_analyze,
      CASE WHEN n_dead_tup > (current_setting('autovacuum_vacuum_threshold')::int + current_setting('autovacuum_vacuum_scale_factor')::float * n_live_tup) THEN true ELSE false END AS needs_vacuum
    FROM pg_stat_user_tables
    WHERE n_live_tup + n_dead_tup > 100
    ORDER BY n_dead_tup DESC LIMIT 30`);

    res.json({ tables: bloat.rows });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// ════════════════════════════════════════════
// ROLE MANAGER ENGINE
// ════════════════════════════════════════════

// Create user with predefined templates
app.post("/api/servers/:id/roles/create", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const { template, username, password, database, schemas } = req.body;
    if (!username || !password) return res.status(400).json({ error: "Username and password required" });
    const sqls = [];
    const schemaList = schemas || ["public"];

    // Create role
    sqls.push(`CREATE USER ${username} WITH PASSWORD '${password}' LOGIN;`);

    switch (template) {
      case "readonly":
        sqls.push(`GRANT CONNECT ON DATABASE "${database}" TO ${username};`);
        sqls.push(`GRANT pg_read_all_data TO ${username};`);
        for (const s of schemaList) {
          sqls.push(`GRANT USAGE ON SCHEMA ${s} TO ${username};`);
          sqls.push(`GRANT SELECT ON ALL TABLES IN SCHEMA ${s} TO ${username};`);
          sqls.push(`ALTER DEFAULT PRIVILEGES IN SCHEMA ${s} GRANT SELECT ON TABLES TO ${username};`);
        }
        sqls.push(`COMMENT ON ROLE ${username} IS 'Read-Only User | DB: ${database} | Created: ${new Date().toISOString().slice(0,10)}';`);
        break;

      case "readwrite":
        sqls.push(`GRANT CONNECT ON DATABASE "${database}" TO ${username};`);
        sqls.push(`GRANT pg_read_all_data TO ${username};`);
        sqls.push(`GRANT pg_write_all_data TO ${username};`);
        for (const s of schemaList) {
          sqls.push(`GRANT USAGE ON SCHEMA ${s} TO ${username};`);
          sqls.push(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${s} TO ${username};`);
          sqls.push(`GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA ${s} TO ${username};`);
          sqls.push(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ${s} TO ${username};`);
          sqls.push(`ALTER DEFAULT PRIVILEGES IN SCHEMA ${s} GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${username};`);
          sqls.push(`ALTER DEFAULT PRIVILEGES IN SCHEMA ${s} GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO ${username};`);
          sqls.push(`ALTER DEFAULT PRIVILEGES IN SCHEMA ${s} GRANT EXECUTE ON FUNCTIONS TO ${username};`);
        }
        sqls.push(`COMMENT ON ROLE ${username} IS 'Read-Write User | DB: ${database} | Created: ${new Date().toISOString().slice(0,10)}';`);
        break;

      case "app_user":
        sqls.push(`GRANT CONNECT ON DATABASE "${database}" TO ${username};`);
        sqls.push(`GRANT pg_read_all_data TO ${username};`);
        sqls.push(`GRANT pg_write_all_data TO ${username};`);
        for (const s of schemaList) {
          sqls.push(`GRANT USAGE ON SCHEMA ${s} TO ${username};`);
          sqls.push(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${s} TO ${username};`);
          sqls.push(`GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA ${s} TO ${username};`);
          sqls.push(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ${s} TO ${username};`);
          sqls.push(`GRANT EXECUTE ON ALL PROCEDURES IN SCHEMA ${s} TO ${username};`);
          sqls.push(`ALTER DEFAULT PRIVILEGES IN SCHEMA ${s} GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${username};`);
          sqls.push(`ALTER DEFAULT PRIVILEGES IN SCHEMA ${s} GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO ${username};`);
          sqls.push(`ALTER DEFAULT PRIVILEGES IN SCHEMA ${s} GRANT EXECUTE ON FUNCTIONS TO ${username};`);
        }
        sqls.push(`ALTER ROLE ${username} SET statement_timeout = '30s';`);
        sqls.push(`COMMENT ON ROLE ${username} IS 'Application User | DB: ${database} | Permissions: RW + EXECUTE + Future Objects | Created: ${new Date().toISOString().slice(0,10)}';`);
        break;

      case "admin":
        sqls.push(`GRANT CONNECT ON DATABASE "${database}" TO ${username};`);
        sqls.push(`GRANT pg_read_all_data TO ${username};`);
        sqls.push(`GRANT pg_write_all_data TO ${username};`);
        for (const s of schemaList) {
          sqls.push(`GRANT ALL ON SCHEMA ${s} TO ${username};`);
          sqls.push(`GRANT ALL ON ALL TABLES IN SCHEMA ${s} TO ${username};`);
          sqls.push(`GRANT ALL ON ALL SEQUENCES IN SCHEMA ${s} TO ${username};`);
          sqls.push(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ${s} TO ${username};`);
          sqls.push(`ALTER DEFAULT PRIVILEGES IN SCHEMA ${s} GRANT ALL ON TABLES TO ${username};`);
          sqls.push(`ALTER DEFAULT PRIVILEGES IN SCHEMA ${s} GRANT ALL ON SEQUENCES TO ${username};`);
          sqls.push(`ALTER DEFAULT PRIVILEGES IN SCHEMA ${s} GRANT EXECUTE ON FUNCTIONS TO ${username};`);
        }
        sqls.push(`COMMENT ON ROLE ${username} IS 'Admin User | DB: ${database} | Permissions: Full Admin | Created: ${new Date().toISOString().slice(0,10)}';`);
        break;

      case "monitoring":
        sqls.push(`GRANT CONNECT ON DATABASE "${database}" TO ${username};`);
        sqls.push(`GRANT pg_monitor TO ${username};`);
        sqls.push(`GRANT pg_read_all_settings TO ${username};`);
        sqls.push(`GRANT pg_read_all_stats TO ${username};`);
        sqls.push(`COMMENT ON ROLE ${username} IS 'Monitoring User | DB: ${database} | Permissions: pg_monitor | Created: ${new Date().toISOString().slice(0,10)}';`);
        break;

      case "replication":
        sqls[0] = `CREATE USER ${username} WITH PASSWORD '${password}' LOGIN REPLICATION;`;
        sqls.push(`COMMENT ON ROLE ${username} IS 'Replication User | Created: ${new Date().toISOString().slice(0,10)}';`);
        break;

      default:
        return res.status(400).json({ error: "Unknown template: " + template });
    }

    res.json({ sqls, template, username, database, schemas: schemaList });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Execute role SQL commands
app.post("/api/servers/:id/roles/execute", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const { sqls } = req.body;
    const results = [];
    for (const sql of sqls) {
      try {
        await pool.query(sql);
        results.push({ sql, ok: true });
      } catch(e) { results.push({ sql, ok: false, error: e.message }); }
    }
    res.json({ results, succeeded: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Get detailed privileges for a role
app.get("/api/servers/:id/roles/:role/privileges", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const role = req.params.role;
    const privs = {};

    // Role attributes
    privs.attributes = (await pool.query(`SELECT rolname, rolsuper, rolcreaterole, rolcreatedb, rolcanlogin, rolreplication, rolconnlimit,
      rolvaliduntil, ARRAY(SELECT b.rolname FROM pg_auth_members m JOIN pg_roles b ON m.roleid = b.oid WHERE m.member = r.oid) AS member_of,
      pg_catalog.shobj_description(r.oid, 'pg_authid') AS comment
    FROM pg_roles r WHERE rolname = $1`, [role])).rows[0];

    // Database privileges
    privs.databases = (await pool.query(`SELECT datname,
      pg_catalog.has_database_privilege($1, datname, 'CONNECT') AS connect,
      pg_catalog.has_database_privilege($1, datname, 'CREATE') AS create_priv,
      pg_catalog.has_database_privilege($1, datname, 'TEMP') AS temp
    FROM pg_database WHERE datistemplate = false ORDER BY datname`, [role])).rows;

    // Schema privileges
    privs.schemas = (await pool.query(`SELECT nspname AS schema,
      pg_catalog.has_schema_privilege($1, nspname, 'USAGE') AS usage,
      pg_catalog.has_schema_privilege($1, nspname, 'CREATE') AS create_priv
    FROM pg_namespace WHERE nspname NOT IN ('pg_catalog','information_schema','pg_toast') ORDER BY nspname`, [role])).rows;

    // Table privileges (sample first 50)
    privs.tables = (await pool.query(`SELECT schemaname, tablename,
      pg_catalog.has_table_privilege($1, schemaname||'.'||tablename, 'SELECT') AS select_priv,
      pg_catalog.has_table_privilege($1, schemaname||'.'||tablename, 'INSERT') AS insert_priv,
      pg_catalog.has_table_privilege($1, schemaname||'.'||tablename, 'UPDATE') AS update_priv,
      pg_catalog.has_table_privilege($1, schemaname||'.'||tablename, 'DELETE') AS delete_priv,
      pg_catalog.has_table_privilege($1, schemaname||'.'||tablename, 'TRUNCATE') AS truncate_priv
    FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema') ORDER BY schemaname, tablename LIMIT 50`, [role])).rows;

    // Function privileges (sample)
    privs.functions = (await pool.query(`SELECT n.nspname AS schema, p.proname AS function,
      pg_catalog.has_function_privilege($1, p.oid, 'EXECUTE') AS execute_priv
    FROM pg_proc p JOIN pg_namespace n ON p.pronamespace = n.oid
    WHERE n.nspname NOT IN ('pg_catalog','information_schema') ORDER BY n.nspname, p.proname LIMIT 30`, [role])).rows;

    // Default privileges
    privs.default_privs = (await pool.query(`SELECT pg_catalog.pg_get_userbyid(defaclrole) AS grantor,
      defaclnamespace::regnamespace AS schema,
      CASE defaclobjtype WHEN 'r' THEN 'TABLE' WHEN 'S' THEN 'SEQUENCE' WHEN 'f' THEN 'FUNCTION' WHEN 'T' THEN 'TYPE' WHEN 'n' THEN 'SCHEMA' END AS object_type,
      array_to_string(defaclacl, ', ') AS acl
    FROM pg_default_acl WHERE array_to_string(defaclacl, ',') LIKE '%' || $1 || '%' ORDER BY grantor, schema`, [role])).rows;

    res.json(privs);
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Grant/Revoke privilege
app.post("/api/servers/:id/roles/:role/grant", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const { action, privilege, objectType, objectName } = req.body;
    const role = req.params.role;
    // Validate inputs
    if (!["GRANT", "REVOKE"].includes(action)) return res.status(400).json({ error: "Action must be GRANT or REVOKE" });
    const sql = `${action} ${privilege} ON ${objectType} ${objectName} ${action === "GRANT" ? "TO" : "FROM"} ${role};`;
    await pool.query(sql);
    res.json({ ok: true, sql });
  } catch (err) { res.status(400).json({ error: err.message, sql: req.body }); }
});

// Grant/Revoke predefined role membership
app.post("/api/servers/:id/roles/:role/membership", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const { action, targetRole } = req.body;
    const role = req.params.role;
    const sql = action === "GRANT" ? `GRANT ${targetRole} TO ${role};` : `REVOKE ${targetRole} FROM ${role};`;
    await pool.query(sql);
    res.json({ ok: true, sql });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// List available schemas for a database
app.get("/api/servers/:id/roles/schemas", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const s = await pool.query(`SELECT nspname FROM pg_namespace WHERE nspname NOT IN ('pg_catalog','information_schema','pg_toast','pg_temp_1','pg_toast_temp_1') ORDER BY nspname`);
    res.json(s.rows.map(r => r.nspname));
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// ════════════════════════════════════════════
// PERFORMANCE INSIGHTS ENGINE (AWS PI-style)
// ════════════════════════════════════════════

// AAS history store — lightweight sampling
const aasHistory = {}; // serverId -> [{ts, aas, by_wait, by_sql, by_user, by_host, by_db}]
const AAS_MAX_POINTS = 360; // 1 hour at 10s intervals

// Sample AAS (Average Active Sessions) — call periodically
app.get("/api/servers/:id/pi/sample", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const id = req.params.id;

    // 1. Active sessions snapshot
    const snap = await pool.query(`SELECT
      pid, usename, datname, client_addr, state, wait_event_type, wait_event,
      left(query, 200) AS query,
      CASE
        WHEN state = 'active' AND wait_event_type IS NULL THEN 'CPU'
        WHEN state = 'active' AND wait_event_type = 'Lock' THEN 'Lock'
        WHEN state = 'active' AND wait_event_type = 'IO' THEN 'IO'
        WHEN state = 'active' AND wait_event_type = 'LWLock' THEN 'LWLock'
        WHEN state = 'active' AND wait_event_type = 'Client' THEN 'Client'
        WHEN state = 'active' AND wait_event_type = 'IPC' THEN 'IPC'
        WHEN state = 'active' AND wait_event_type = 'BufferPin' THEN 'BufferPin'
        WHEN state = 'active' THEN COALESCE(wait_event_type, 'CPU')
        WHEN state = 'idle in transaction' THEN 'IdleInTransaction'
        ELSE 'Other'
      END AS load_category,
      extract(epoch from (now() - query_start))::numeric(10,1) AS query_duration_sec
    FROM pg_stat_activity
    WHERE backend_type = 'client backend'
      AND pid <> pg_backend_pid()
      AND state IN ('active', 'idle in transaction')
    ORDER BY query_start ASC`);

    const aas = snap.rows.length;

    // Group by wait event type
    const byWait = {};
    const bySql = {};
    const byUser = {};
    const byHost = {};
    const byDb = {};

    for (const s of snap.rows) {
      const cat = s.load_category;
      byWait[cat] = (byWait[cat] || 0) + 1;

      const sqlKey = s.query ? s.query.substring(0, 80).replace(/\s+/g, " ").trim() : "(no query)";
      bySql[sqlKey] = (bySql[sqlKey] || 0) + 1;

      const user = s.usename || "unknown";
      byUser[user] = (byUser[user] || 0) + 1;

      const host = s.client_addr || "local";
      byHost[host] = (byHost[host] || 0) + 1;

      const db = s.datname || "unknown";
      byDb[db] = (byDb[db] || 0) + 1;
    }

    // Store in history
    if (!aasHistory[id]) aasHistory[id] = [];
    const point = { ts: Date.now(), aas, by_wait: byWait, by_sql: bySql, by_user: byUser, by_host: byHost, by_db: byDb };
    aasHistory[id].push(point);
    if (aasHistory[id].length > AAS_MAX_POINTS) aasHistory[id] = aasHistory[id].slice(-AAS_MAX_POINTS);

    // 2. Max vCPU (approximate from max_worker_processes or CPU count)
    const cpuInfo = await pool.query(`SELECT current_setting('max_worker_processes')::int AS workers,
      current_setting('max_connections')::int AS max_conn`);
    const maxVCPU = Math.min(cpuInfo.rows[0].workers, 16); // Approximate vCPU

    res.json({
      current: point,
      sessions: snap.rows,
      maxVCPU,
      history: aasHistory[id],
    });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Top SQL statistics from pg_stat_statements
app.get("/api/servers/:id/pi/top-sql", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const period = req.query.order || "total_exec_time"; // total_exec_time, mean_exec_time, calls

    const topSql = await pool.query(`SELECT
      queryid,
      left(query, 300) AS query,
      calls,
      round(total_exec_time::numeric, 2) AS total_time_ms,
      round(mean_exec_time::numeric, 2) AS avg_latency_ms,
      round(min_exec_time::numeric, 2) AS min_ms,
      round(max_exec_time::numeric, 2) AS max_ms,
      round(stddev_exec_time::numeric, 2) AS stddev_ms,
      rows,
      rows / NULLIF(calls, 0) AS rows_per_call,
      shared_blks_hit,
      shared_blks_read,
      round(100.0 * shared_blks_hit / NULLIF(shared_blks_hit + shared_blks_read, 0), 1) AS cache_hit_pct,
      temp_blks_read + temp_blks_written AS temp_blks,
      round((total_exec_time / NULLIF(sum(total_exec_time) OVER(), 0) * 100)::numeric, 2) AS pct_of_total,
      round((calls::numeric / NULLIF(extract(epoch from (now() - pg_postmaster_start_time())), 0))::numeric, 4) AS calls_per_sec
    FROM pg_stat_statements
    WHERE calls > 2 AND query NOT LIKE '%pg_stat_statements%'
    ORDER BY ${period === "calls" ? "calls" : period === "mean_exec_time" ? "mean_exec_time" : "total_exec_time"} DESC
    LIMIT 25`);

    // Summary
    const summary = await pool.query(`SELECT
      count(*) AS total_queries,
      sum(calls) AS total_calls,
      round(sum(total_exec_time)::numeric, 0) AS total_time_ms,
      round(avg(mean_exec_time)::numeric, 2) AS avg_latency_ms
    FROM pg_stat_statements WHERE calls > 0`);

    res.json({ queries: topSql.rows, summary: summary.rows[0] });
  } catch (err) {
    // pg_stat_statements not available
    res.status(400).json({ error: `pg_stat_statements not available: ${err.message}. Enable with: shared_preload_libraries = 'pg_stat_statements'` });
  }
});

// Wait event statistics
app.get("/api/servers/:id/pi/wait-stats", async (req, res) => {
  try {
    const pool = getPool(req.params.id);

    const waits = await pool.query(`SELECT
      COALESCE(wait_event_type, 'CPU (no wait)') AS wait_type,
      COALESCE(wait_event, 'Running on CPU') AS wait_event,
      count(*) AS sessions,
      array_agg(DISTINCT usename) AS users,
      array_agg(DISTINCT datname) AS databases,
      array_agg(pid ORDER BY pid) AS pids
    FROM pg_stat_activity
    WHERE backend_type = 'client backend'
      AND state = 'active'
      AND pid <> pg_backend_pid()
    GROUP BY wait_event_type, wait_event
    ORDER BY count DESC`);

    // Also get idle-in-transaction as a separate category
    const idleTxn = await pool.query(`SELECT count(*)::int AS c,
      array_agg(DISTINCT usename) AS users,
      array_agg(pid) AS pids
    FROM pg_stat_activity WHERE state = 'idle in transaction'`);

    res.json({ waits: waits.rows, idle_in_txn: idleTxn.rows[0] });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// ════════════════════════════════════════════
// CDC MONITOR ENGINE
// ════════════════════════════════════════════

// CDC pipeline config store
const CDC_CONFIG_FILE = path.join(__dirname, "cdc_config.json");
function loadCdcConfig() { try { return JSON.parse(fs.readFileSync(CDC_CONFIG_FILE, "utf8")); } catch(e) { return {}; } }
function saveCdcConfig(cfg) { fs.writeFileSync(CDC_CONFIG_FILE, JSON.stringify(cfg, null, 2)); }

// Save/load CDC config
app.get("/api/cdc/config", (req, res) => res.json(loadCdcConfig()));
app.post("/api/cdc/config", (req, res) => { saveCdcConfig(req.body); res.json({ ok: true }); });

// PostgreSQL Logical Replication status (publisher side)
app.get("/api/servers/:id/cdc/replication", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const results = {};

    // 1. Replication slots
    results.slots = (await pool.query(`SELECT slot_name, slot_type, active, database,
      pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)) AS retained_wal,
      pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn) AS retained_bytes,
      wal_status, safe_wal_size,
      CASE WHEN active THEN '🟢 Active' ELSE '🔴 Inactive' END AS status_display
    FROM pg_replication_slots ORDER BY slot_name`)).rows;

    // 2. Streaming replication connections
    results.streaming = (await pool.query(`SELECT pid, usename, client_addr, state,
      sent_lsn, write_lsn, flush_lsn, replay_lsn,
      pg_size_pretty(pg_wal_lsn_diff(sent_lsn, replay_lsn)) AS replay_lag_bytes,
      COALESCE(extract(epoch from write_lag)::numeric(10,1), 0) AS write_lag_sec,
      COALESCE(extract(epoch from flush_lag)::numeric(10,1), 0) AS flush_lag_sec,
      COALESCE(extract(epoch from replay_lag)::numeric(10,1), 0) AS replay_lag_sec,
      sync_state, reply_time
    FROM pg_stat_replication ORDER BY client_addr`)).rows;

    // 3. Publications
    results.publications = (await pool.query(`SELECT pubname, puballtables, pubinsert, pubupdate, pubdelete, pubtruncate
    FROM pg_publication ORDER BY pubname`).catch(() => ({ rows: [] }))).rows;

    // 4. Publication tables
    results.pub_tables = (await pool.query(`SELECT pubname, schemaname, tablename
    FROM pg_publication_tables ORDER BY pubname, schemaname, tablename`).catch(() => ({ rows: [] }))).rows;

    // 5. WAL info
    results.wal = (await pool.query(`SELECT pg_current_wal_lsn() AS current_lsn,
      pg_walfile_name(pg_current_wal_lsn()) AS current_wal_file,
      (SELECT count(*) FROM pg_ls_waldir()) AS wal_files,
      (SELECT pg_size_pretty(sum(size)) FROM pg_ls_waldir()) AS wal_size,
      current_setting('wal_level') AS wal_level,
      current_setting('max_wal_senders') AS max_wal_senders,
      current_setting('max_replication_slots') AS max_replication_slots
    `).catch(() => ({ rows: [{}] }))).rows[0];

    res.json(results);
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Subscription status (subscriber side)
app.get("/api/servers/:id/cdc/subscriptions", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const results = {};

    results.subscriptions = (await pool.query(`SELECT subname, subenabled,
      subconninfo,
      subslotname, subsynccommit, subpublications
    FROM pg_subscription ORDER BY subname`).catch(() => ({ rows: [] }))).rows;

    results.sub_status = (await pool.query(`SELECT subname, received_lsn, latest_end_lsn,
      latest_end_time,
      CASE WHEN latest_end_time IS NOT NULL
        THEN extract(epoch from (now() - latest_end_time))::int || 's ago'
        ELSE 'never' END AS last_activity
    FROM pg_stat_subscription ORDER BY subname`).catch(() => ({ rows: [] }))).rows;

    results.sub_tables = (await pool.query(`SELECT
      srsubid::regsubscription AS subscription,
      srrelid::regclass AS table_name,
      CASE srsubstate WHEN 'i' THEN 'init' WHEN 'd' THEN 'data_copy' WHEN 'f' THEN 'table_sync_done'
        WHEN 's' THEN 'synced' WHEN 'r' THEN 'streaming' ELSE srsubstate END AS state,
      srsublsn AS lsn
    FROM pg_subscription_rel ORDER BY srrelid::regclass::text`).catch(() => ({ rows: [] }))).rows;

    res.json(results);
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Row count comparison (publisher vs subscriber via dblink or FDW)
app.post("/api/servers/:id/cdc/row-compare", async (req, res) => {
  try {
    const { subscriberServerId, tables, publisherSchema, subscriberSchema } = req.body;
    const pubPool = getPool(req.params.id);
    const subPool = getPool(subscriberServerId);
    const pubSchema = publisherSchema || "public";
    const subSchema = subscriberSchema || "public";

    const results = [];
    const tableList = tables || [];

    // If no tables specified, get all user tables
    let tablesToCheck = tableList;
    if (tablesToCheck.length === 0) {
      const t = await pubPool.query(`SELECT tablename FROM pg_tables WHERE schemaname = $1 ORDER BY tablename`, [pubSchema]);
      tablesToCheck = t.rows.map(r => r.tablename);
    }

    for (const table of tablesToCheck.slice(0, 100)) {
      try {
        const pubCount = await pubPool.query(`SELECT count(*)::int AS c FROM ${pubSchema}.${table}`);
        let subCount;
        try { subCount = await subPool.query(`SELECT count(*)::int AS c FROM ${subSchema}.${table}`); }
        catch(e) { results.push({ table, publisher: pubCount.rows[0].c, subscriber: null, diff: null, status: "missing", error: "Table not found on subscriber" }); continue; }

        const pub = pubCount.rows[0].c;
        const sub = subCount.rows[0].c;
        const diff = pub - sub;
        results.push({
          table, publisher: pub, subscriber: sub, diff,
          status: diff === 0 ? "synced" : diff > 0 ? "behind" : "ahead",
          pct: pub > 0 ? Math.round(sub / pub * 100) : 100,
        });
      } catch(e) { results.push({ table, publisher: null, subscriber: null, diff: null, status: "error", error: e.message }); }
    }

    const synced = results.filter(r => r.status === "synced").length;
    const behind = results.filter(r => r.status === "behind").length;
    const missing = results.filter(r => r.status === "missing").length;

    results.sort((a, b) => { const ord = { behind: 0, missing: 1, error: 2, ahead: 3, synced: 4 }; return (ord[a.status] ?? 5) - (ord[b.status] ?? 5); });

    res.json({ results, summary: { total: results.length, synced, behind, missing, errors: results.filter(r => r.status === "error").length } });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Kafka Connect REST API proxy (for Debezium connectors)
app.post("/api/cdc/kafka-connect", async (req, res) => {
  try {
    const { connectUrl, endpoint, method } = req.body;
    if (!connectUrl) return res.status(400).json({ error: "Kafka Connect URL required" });

    const url = `${connectUrl.replace(/\/$/, "")}${endpoint || "/connectors"}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      const r = await fetch(url, {
        method: method || "GET",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
      });
      clearTimeout(timeout);
      const data = await r.json();
      res.json(data);
    } catch (fetchErr) {
      clearTimeout(timeout);
      const msg = fetchErr.name === "AbortError" ? `Timeout connecting to ${connectUrl} (8s)` : fetchErr.message;
      res.status(502).json({ error: `Cannot reach Kafka Connect at ${connectUrl}: ${msg}. Ensure the URL is accessible from this machine and port 8083 is open.` });
    }
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Full CDC pipeline health assessment
app.post("/api/servers/:id/cdc/health", async (req, res) => {
  try {
    const { subscriberServerId, connectUrl } = req.body;
    const pool = getPool(req.params.id);
    const checks = [];
    let score = 0; let maxScore = 0;

    // 1. Replication slots
    const slots = await pool.query(`SELECT slot_name, active, wal_status,
      pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn) AS lag_bytes
    FROM pg_replication_slots`);
    const inactiveSlots = slots.rows.filter(s => !s.active);
    const lostSlots = slots.rows.filter(s => s.wal_status === "lost");
    checks.push({ name: "Replication Slots", score: inactiveSlots.length === 0 && lostSlots.length === 0 ? 15 : inactiveSlots.length === 0 ? 10 : 0, max: 15,
      detail: `${slots.rows.length} slots: ${slots.rows.filter(s => s.active).length} active, ${inactiveSlots.length} inactive${lostSlots.length > 0 ? `, ${lostSlots.length} LOST` : ""}`,
      status: lostSlots.length > 0 ? "critical" : inactiveSlots.length > 0 ? "critical" : "good" });

    // 2. Streaming replication lag
    const repl = await pool.query(`SELECT client_addr,
      COALESCE(extract(epoch from replay_lag)::numeric(10,1), 0) AS lag_sec,
      pg_wal_lsn_diff(sent_lsn, replay_lsn) AS lag_bytes
    FROM pg_stat_replication`);
    const maxLag = Math.max(0, ...repl.rows.map(r => parseFloat(r.lag_sec)));
    checks.push({ name: "Replication Lag", score: maxLag < 1 ? 15 : maxLag < 5 ? 10 : maxLag < 30 ? 5 : 0, max: 15,
      detail: repl.rows.length > 0 ? `${repl.rows.length} subscribers, max lag: ${maxLag}s` : "No active replication",
      status: repl.rows.length === 0 ? "info" : maxLag > 30 ? "critical" : maxLag > 5 ? "warning" : "good" });

    // 3. WAL retention
    const walSize = await pool.query(`SELECT sum(size) AS bytes FROM pg_ls_waldir()`).catch(() => ({ rows: [{ bytes: 0 }] }));
    const walGB = parseInt(walSize.rows[0]?.bytes || 0) / 1024 / 1024 / 1024;
    checks.push({ name: "WAL Size", score: walGB < 2 ? 10 : walGB < 5 ? 7 : walGB < 10 ? 3 : 0, max: 10,
      detail: `${walGB.toFixed(2)} GB`, status: walGB > 10 ? "critical" : walGB > 5 ? "warning" : "good" });

    // 4. Publication health
    const pubs = await pool.query(`SELECT count(*)::int AS c FROM pg_publication`).catch(() => ({ rows: [{ c: 0 }] }));
    const pubTables = await pool.query(`SELECT count(*)::int AS c FROM pg_publication_tables`).catch(() => ({ rows: [{ c: 0 }] }));
    checks.push({ name: "Publications", score: parseInt(pubs.rows[0].c) > 0 ? 10 : 0, max: 10,
      detail: `${pubs.rows[0].c} publications, ${pubTables.rows[0].c} tables`, status: parseInt(pubs.rows[0].c) > 0 ? "good" : "warning" });

    // 5. WAL level
    const walLevel = await pool.query(`SELECT current_setting('wal_level') AS v`);
    checks.push({ name: "WAL Level", score: walLevel.rows[0].v === "logical" ? 10 : walLevel.rows[0].v === "replica" ? 7 : 0, max: 10,
      detail: walLevel.rows[0].v, status: walLevel.rows[0].v === "logical" ? "good" : "warning" });

    // 6. Subscriber check (if provided)
    if (subscriberServerId) {
      try {
        const subPool = getPool(subscriberServerId);
        const subs = await subPool.query(`SELECT subname, subenabled FROM pg_subscription`);
        const disabledSubs = subs.rows.filter(s => !s.subenabled);
        checks.push({ name: "Subscriptions", score: disabledSubs.length === 0 && subs.rows.length > 0 ? 15 : subs.rows.length > 0 ? 8 : 0, max: 15,
          detail: `${subs.rows.length} subscriptions: ${subs.rows.filter(s => s.subenabled).length} enabled, ${disabledSubs.length} disabled`,
          status: disabledSubs.length > 0 ? "warning" : subs.rows.length > 0 ? "good" : "info" });

        const subRel = await subPool.query(`SELECT srsubstate, count(*)::int AS c FROM pg_subscription_rel GROUP BY srsubstate`);
        const streaming = subRel.rows.find(r => r.srsubstate === "r")?.c || 0;
        const total = subRel.rows.reduce((a, r) => a + r.c, 0);
        checks.push({ name: "Table Sync Status", score: streaming === total && total > 0 ? 15 : streaming > 0 ? Math.round(streaming / total * 15) : 0, max: 15,
          detail: `${streaming}/${total} tables streaming`,
          status: streaming === total && total > 0 ? "good" : streaming > total * 0.9 ? "warning" : "critical" });
      } catch(e) { checks.push({ name: "Subscriber", score: 0, max: 15, detail: `Error: ${e.message}`, status: "error" }); }
    }

    // 7. Kafka Connect (if URL provided)
    if (connectUrl) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 8000);
        const r = await fetch(`${connectUrl}/connectors?expand=status`, { signal: controller.signal });
        clearTimeout(timeout);
        const connectors = await r.json();
        const connNames = Object.keys(connectors);
        const running = connNames.filter(n => connectors[n]?.status?.connector?.state === "RUNNING");
        const failed = connNames.filter(n => connectors[n]?.status?.connector?.state === "FAILED");
        checks.push({ name: "Kafka Connectors", score: failed.length === 0 ? 10 : 0, max: 10,
          detail: `${connNames.length} connectors: ${running.length} running, ${failed.length} failed. [${connNames.join(", ")}]`,
          status: failed.length > 0 ? "critical" : "good" });
      } catch(e) { checks.push({ name: "Kafka Connect", score: 0, max: 10, detail: `Cannot reach ${connectUrl}: ${e.message}`, status: "error" }); }
    }

    const totalScore = checks.reduce((a, c) => a + c.score, 0);
    const totalMax = checks.reduce((a, c) => a + c.max, 0);
    const pct = Math.round(totalScore / totalMax * 100);
    const grade = pct >= 95 ? "A+" : pct >= 90 ? "A" : pct >= 80 ? "B" : pct >= 70 ? "C" : pct >= 50 ? "D" : "F";

    res.json({ score: totalScore, maxScore: totalMax, pct, grade, checks });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// ════════════════════════════════════════════
// TUNING ADVISOR (DBtune-style)
// ════════════════════════════════════════════

// Collect comprehensive workload profile
app.get("/api/servers/:id/tuning/workload", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const profile = {};

    // 1. Server hardware & version
    const hw = await pool.query(`SELECT version() AS version,
      current_setting('server_version') AS pg_version,
      pg_postmaster_start_time() AS started,
      now() - pg_postmaster_start_time() AS uptime,
      (SELECT count(*) FROM pg_stat_activity) AS current_connections,
      current_setting('max_connections')::int AS max_connections`);
    profile.server = hw.rows[0];

    // 2. Current config (tunable params)
    const cfg = await pool.query(`SELECT name, setting, unit, boot_val, reset_val, context,
      CASE WHEN context = 'postmaster' THEN 'restart' ELSE 'reload' END AS change_type,
      short_desc
    FROM pg_settings WHERE name IN (
      'shared_buffers','effective_cache_size','work_mem','maintenance_work_mem',
      'max_connections','max_worker_processes','max_parallel_workers','max_parallel_workers_per_gather',
      'wal_buffers','checkpoint_completion_target','checkpoint_timeout',
      'random_page_cost','effective_io_concurrency','seq_page_cost',
      'default_statistics_target','min_wal_size','max_wal_size',
      'wal_compression','huge_pages','shared_preload_libraries',
      'bgwriter_delay','bgwriter_lru_maxpages','bgwriter_lru_multiplier',
      'idle_in_transaction_session_timeout','statement_timeout',
      'log_min_duration_statement','log_checkpoints','log_connections','log_disconnections',
      'autovacuum_max_workers','autovacuum_naptime','autovacuum_vacuum_threshold',
      'autovacuum_vacuum_scale_factor','autovacuum_analyze_threshold','autovacuum_analyze_scale_factor',
      'temp_buffers','max_parallel_maintenance_workers','jit'
    ) ORDER BY name`);
    profile.config = cfg.rows;

    // 3. Database sizes & activity
    const dbs = await pool.query(`SELECT datname, pg_database_size(datname) AS size_bytes,
      pg_size_pretty(pg_database_size(datname)) AS size,
      numbackends, xact_commit, xact_rollback, blks_read, blks_hit,
      tup_returned, tup_fetched, tup_inserted, tup_updated, tup_deleted,
      temp_files, temp_bytes, deadlocks,
      round(100.0 * blks_hit / NULLIF(blks_hit + blks_read, 0), 2) AS cache_hit_pct
    FROM pg_stat_database WHERE datname NOT IN ('template0','template1')
    ORDER BY pg_database_size(datname) DESC`);
    profile.databases = dbs.rows;
    profile.total_size_bytes = dbs.rows.reduce((a, d) => a + parseInt(d.size_bytes), 0);

    // 4. Top queries from pg_stat_statements
    let topQueries = [];
    try {
      const tq = await pool.query(`SELECT left(query, 200) AS query, calls,
        round(total_exec_time::numeric, 2) AS total_ms,
        round(mean_exec_time::numeric, 2) AS avg_ms,
        round(stddev_exec_time::numeric, 2) AS stddev_ms,
        rows, shared_blks_hit, shared_blks_read,
        round(100.0 * shared_blks_hit / NULLIF(shared_blks_hit + shared_blks_read, 0), 1) AS query_cache_hit,
        temp_blks_read, temp_blks_written
      FROM pg_stat_statements WHERE calls > 5
      ORDER BY total_exec_time DESC LIMIT 20`);
      topQueries = tq.rows;
    } catch(e) { /* pg_stat_statements not available */ }
    profile.top_queries = topQueries;

    // 5. Workload classification
    const workload = await pool.query(`SELECT
      sum(xact_commit + xact_rollback) AS total_xacts,
      sum(tup_inserted + tup_updated + tup_deleted) AS total_writes,
      sum(tup_returned + tup_fetched) AS total_reads,
      sum(blks_hit) AS total_hits, sum(blks_read) AS total_reads_disk,
      sum(temp_files) AS total_temp_files, sum(temp_bytes) AS total_temp_bytes,
      sum(deadlocks) AS total_deadlocks
    FROM pg_stat_database WHERE datname NOT IN ('template0','template1')`);
    const wl = workload.rows[0];
    const reads = parseInt(wl.total_reads) || 1;
    const writes = parseInt(wl.total_writes) || 0;
    const readPct = Math.round(reads / (reads + writes) * 100);
    profile.workload = {
      ...wl,
      classification: readPct > 80 ? "Read-Heavy (OLAP-like)" : readPct > 50 ? "Mixed (OLTP)" : "Write-Heavy",
      read_pct: readPct,
      write_pct: 100 - readPct,
    };

    // 6. Connection patterns
    const connPatterns = await pool.query(`SELECT state, count(*) AS c FROM pg_stat_activity
      WHERE backend_type = 'client backend' GROUP BY state ORDER BY c DESC`);
    profile.connection_patterns = connPatterns.rows;

    // 7. Index usage
    const indexUsage = await pool.query(`SELECT
      (SELECT count(*) FROM pg_stat_user_indexes WHERE idx_scan = 0 AND pg_relation_size(indexrelid) > 1048576) AS unused_indexes,
      (SELECT count(*) FROM pg_stat_user_tables WHERE seq_scan > 100 AND pg_relation_size(relid) > 10485760) AS seq_scan_tables,
      (SELECT count(*) FROM pg_stat_user_tables WHERE n_dead_tup > 10000) AS bloated_tables,
      (SELECT pg_size_pretty(sum(pg_relation_size(indexrelid))) FROM pg_stat_user_indexes WHERE idx_scan = 0 AND pg_relation_size(indexrelid) > 1048576) AS unused_index_size`);
    profile.index_stats = indexUsage.rows[0];

    // 8. WAL & checkpoint info
    const wal = await pool.query(`SELECT
      (SELECT count(*) FROM pg_ls_waldir()) AS wal_files,
      (SELECT pg_size_pretty(sum(size)) FROM pg_ls_waldir()) AS wal_size,
      (SELECT count(*) FROM pg_replication_slots) AS repl_slots,
      (SELECT count(*) FROM pg_replication_slots WHERE NOT active) AS inactive_slots
    `).catch(() => ({ rows: [{}] }));
    profile.wal = wal.rows[0];

    // 9. Autovacuum health
    const av = await pool.query(`SELECT count(*) AS tables_needing_vacuum
      FROM pg_stat_user_tables WHERE n_dead_tup > autovacuum_vacuum_threshold.setting::int + (autovacuum_vacuum_scale_factor.setting::float * n_live_tup)
      FROM pg_stat_user_tables, (SELECT setting FROM pg_settings WHERE name='autovacuum_vacuum_threshold') autovacuum_vacuum_threshold,
      (SELECT setting FROM pg_settings WHERE name='autovacuum_vacuum_scale_factor') autovacuum_vacuum_scale_factor`).catch(() => ({ rows: [] }));

    res.json(profile);
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Generate AI-powered tuning recommendations
app.post("/api/servers/:id/tuning/recommend", async (req, res) => {
  try {
    const { profile } = req.body;
    if (!profile) return res.status(400).json({ error: "No workload profile" });

    const response = await callClaude(
`You are a PostgreSQL performance tuning expert, similar to DBtune. Analyze the workload profile and generate specific, data-driven configuration recommendations.

For each recommendation, provide:
1. Parameter name
2. Current value
3. Recommended value
4. Change type (reload or restart required)
5. Expected impact (high/medium/low)
6. Reasoning based on the actual workload data

Group recommendations into:
- 🔴 CRITICAL (major performance impact, apply immediately)
- 🟡 IMPORTANT (significant improvement, plan for next window)
- 🟢 NICE-TO-HAVE (minor optimization)

Also provide:
- Overall workload assessment (OLTP/OLAP/Mixed)
- Top bottlenecks identified from the data
- Estimated performance improvement if all critical changes applied
- SQL commands to apply each change (ALTER SYSTEM SET ... ; SELECT pg_reload_conf();)

Be specific — use actual numbers from the profile. Don't give generic advice.
Format with clear sections and code blocks for SQL commands.`,
      `Workload Profile:\n${JSON.stringify(profile, null, 2)}`
    );
    res.json({ recommendations: response });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Quick tuning score (no AI needed — rule-based)
app.get("/api/servers/:id/tuning/score", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const checks = [];
    let totalScore = 0;
    let maxScore = 0;

    // Helper
    const addCheck = async (name, sql, evaluate) => {
      try {
        const r = await pool.query(sql);
        const { score, max, detail, current, recommended } = evaluate(r.rows);
        checks.push({ name, score, max, pct: Math.round(score / max * 100), detail, current, recommended });
        totalScore += score; maxScore += max;
      } catch(e) { checks.push({ name, score: 0, max: 10, pct: 0, detail: `Error: ${e.message}` }); maxScore += 10; }
    };

    // 1. Cache hit ratio
    await addCheck("Cache Hit Ratio", `SELECT round(100.0*sum(blks_hit)/NULLIF(sum(blks_hit+blks_read),0),2) AS v FROM pg_stat_database`,
      (rows) => { const v = parseFloat(rows[0]?.v) || 0; return { score: v >= 99 ? 15 : v >= 97 ? 12 : v >= 95 ? 8 : v >= 90 ? 4 : 0, max: 15, detail: `${v}%`, current: `${v}%`, recommended: v < 99 ? "Increase shared_buffers" : "Optimal" }; });

    // 2. Connection usage
    await addCheck("Connection Usage", `SELECT count(*)::int AS used, current_setting('max_connections')::int AS max FROM pg_stat_activity`,
      (rows) => { const pct = Math.round(rows[0].used / rows[0].max * 100); return { score: pct < 50 ? 10 : pct < 70 ? 7 : pct < 85 ? 3 : 0, max: 10, detail: `${rows[0].used}/${rows[0].max} (${pct}%)`, current: `${pct}%`, recommended: pct > 70 ? "Consider PgBouncer" : "OK" }; });

    // 3. shared_buffers sizing
    await addCheck("shared_buffers", `SELECT current_setting('shared_buffers') AS v`,
      (rows) => { const v = rows[0].v; const mb = parseInt(v); return { score: mb > 1024 ? 10 : mb > 256 ? 6 : mb > 128 ? 3 : 0, max: 10, detail: v, current: v, recommended: "25% of RAM" }; });

    // 4. effective_cache_size
    await addCheck("effective_cache_size", `SELECT current_setting('effective_cache_size') AS v`,
      (rows) => { const v = rows[0].v; const mb = parseInt(v) * (v.includes("kB") ? 0.001 : v.includes("MB") ? 1 : v.includes("GB") ? 1024 : 0.008); return { score: mb > 4096 ? 10 : mb > 1024 ? 7 : mb > 256 ? 3 : 0, max: 10, detail: v, current: v, recommended: "75% of RAM" }; });

    // 5. work_mem
    await addCheck("work_mem", `SELECT current_setting('work_mem') AS v, (SELECT sum(temp_bytes) FROM pg_stat_database) AS temp_bytes`,
      (rows) => { const v = rows[0].v; const tempMB = parseInt(rows[0].temp_bytes || 0) / 1024 / 1024; return { score: tempMB < 100 ? 8 : tempMB < 1000 ? 4 : 0, max: 8, detail: `${v} (temp files: ${tempMB.toFixed(0)}MB)`, current: v, recommended: tempMB > 100 ? "Increase work_mem" : "OK" }; });

    // 6. random_page_cost
    await addCheck("random_page_cost (SSD)", `SELECT current_setting('random_page_cost') AS v`,
      (rows) => { const v = parseFloat(rows[0].v); return { score: v <= 1.5 ? 8 : v <= 2 ? 5 : 0, max: 8, detail: String(v), current: String(v), recommended: v > 1.5 ? "Set to 1.1 for SSD" : "OK" }; });

    // 7. effective_io_concurrency
    await addCheck("effective_io_concurrency", `SELECT current_setting('effective_io_concurrency') AS v`,
      (rows) => { const v = parseInt(rows[0].v); return { score: v >= 100 ? 7 : v >= 10 ? 4 : 0, max: 7, detail: String(v), current: String(v), recommended: v < 100 ? "Set to 200 for SSD/NVMe" : "OK" }; });

    // 8. idle_in_transaction_session_timeout
    await addCheck("Idle Txn Timeout", `SELECT current_setting('idle_in_transaction_session_timeout') AS v`,
      (rows) => { const v = rows[0].v; return { score: v !== "0" ? 8 : 0, max: 8, detail: v === "0" ? "DISABLED" : v, current: v === "0" ? "Disabled" : v, recommended: v === "0" ? "Set to 5min" : "OK" }; });

    // 9. log_min_duration_statement
    await addCheck("Slow Query Logging", `SELECT current_setting('log_min_duration_statement') AS v`,
      (rows) => { const v = rows[0].v; return { score: v !== "-1" ? 7 : 0, max: 7, detail: v === "-1" ? "DISABLED" : `${v}ms`, current: v === "-1" ? "Disabled" : `${v}ms`, recommended: v === "-1" ? "Set to 500ms" : "OK" }; });

    // 10. Bloated tables
    await addCheck("Table Bloat", `SELECT count(*)::int AS c FROM pg_stat_user_tables WHERE n_dead_tup > 10000`,
      (rows) => { const c = rows[0].c; return { score: c === 0 ? 7 : c <= 3 ? 4 : c <= 10 ? 2 : 0, max: 7, detail: `${c} tables with >10k dead tuples`, current: `${c} bloated`, recommended: c > 0 ? "Run VACUUM" : "Clean" }; });

    // 11. Unused indexes
    await addCheck("Unused Indexes", `SELECT count(*)::int AS c, COALESCE(pg_size_pretty(sum(pg_relation_size(indexrelid))), '0 bytes') AS sz FROM pg_stat_user_indexes WHERE idx_scan = 0 AND pg_relation_size(indexrelid) > 1048576`,
      (rows) => { const c = rows[0].c; return { score: c === 0 ? 5 : c <= 3 ? 3 : 0, max: 5, detail: `${c} unused (${rows[0].sz})`, current: `${c} unused`, recommended: c > 0 ? "DROP unused indexes" : "Clean" }; });

    // 12. checkpoint_completion_target
    await addCheck("Checkpoint Tuning", `SELECT current_setting('checkpoint_completion_target') AS v`,
      (rows) => { const v = parseFloat(rows[0].v); return { score: v >= 0.9 ? 5 : v >= 0.7 ? 3 : 0, max: 5, detail: String(v), current: String(v), recommended: v < 0.9 ? "Set to 0.9" : "OK" }; });

    const overallPct = Math.round(totalScore / maxScore * 100);
    const grade = overallPct >= 90 ? "A" : overallPct >= 80 ? "B" : overallPct >= 70 ? "C" : overallPct >= 50 ? "D" : "F";

    res.json({ score: totalScore, maxScore, pct: overallPct, grade, checks: checks.sort((a, b) => a.pct - b.pct) });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// ════════════════════════════════════════════
// SQL DEVELOPMENT ENGINE
// ════════════════════════════════════════════

// SQL Formatter
app.post("/api/servers/:id/sql/format", (req, res) => {
  try {
    const { sql } = req.body;
    if (!sql) return res.status(400).json({ error: "No SQL" });

    // Simple but effective SQL formatter
    let formatted = sql.trim();

    // Uppercase keywords
    const keywords = ["SELECT","FROM","WHERE","JOIN","LEFT JOIN","RIGHT JOIN","INNER JOIN","FULL OUTER JOIN","CROSS JOIN","ON","AND","OR","NOT","IN","EXISTS","BETWEEN","LIKE","ILIKE","IS NULL","IS NOT NULL","ORDER BY","GROUP BY","HAVING","LIMIT","OFFSET","UNION","UNION ALL","INTERSECT","EXCEPT","INSERT INTO","VALUES","UPDATE","SET","DELETE FROM","CREATE TABLE","CREATE INDEX","CREATE UNIQUE INDEX","CREATE OR REPLACE FUNCTION","CREATE OR REPLACE PROCEDURE","CREATE OR REPLACE VIEW","CREATE MATERIALIZED VIEW","CREATE TRIGGER","CREATE SEQUENCE","CREATE EXTENSION","CREATE SCHEMA","CREATE TYPE","ALTER TABLE","ALTER COLUMN","ADD COLUMN","DROP COLUMN","ADD CONSTRAINT","DROP CONSTRAINT","DROP TABLE","DROP INDEX","DROP FUNCTION","DROP VIEW","RETURNS","LANGUAGE","AS $$","$$ LANGUAGE","BEGIN","END","RETURN","DECLARE","IF","THEN","ELSE","ELSIF","END IF","LOOP","END LOOP","FOR","WHILE","CASE","WHEN","THEN","ELSE","END CASE","WITH","RECURSIVE","DISTINCT","AS","ASC","DESC","NULLS FIRST","NULLS LAST","CASCADE","RESTRICT","IF EXISTS","IF NOT EXISTS","CONCURRENTLY","ANALYZE","EXPLAIN","VACUUM","REINDEX","GRANT","REVOKE","TO","ON","ALL","PRIVILEGES","REFERENCES","FOREIGN KEY","PRIMARY KEY","UNIQUE","CHECK","DEFAULT","NOT NULL","NULL","SERIAL","BIGSERIAL","CONSTRAINT","INDEX"];

    // Replace keywords (case-insensitive) with uppercase, handling word boundaries
    for (const kw of keywords.sort((a, b) => b.length - a.length)) {
      const regex = new RegExp(`\\b${kw.replace(/\s+/g, "\\s+")}\\b`, "gi");
      formatted = formatted.replace(regex, kw);
    }

    // Add newlines before major clauses
    const newlineKeywords = ["SELECT","FROM","WHERE","JOIN","LEFT JOIN","RIGHT JOIN","INNER JOIN","FULL OUTER JOIN","CROSS JOIN","ON","ORDER BY","GROUP BY","HAVING","LIMIT","OFFSET","UNION","UNION ALL","INTERSECT","EXCEPT","SET","VALUES","RETURNS","LANGUAGE","BEGIN","END","DECLARE","WITH","RETURNING"];
    for (const kw of newlineKeywords) {
      const regex = new RegExp(`(?<!^)\\b(${kw})\\b`, "gm");
      formatted = formatted.replace(regex, `\n$1`);
    }

    // Indent after SELECT, FROM, WHERE, etc.
    const lines = formatted.split("\n").map(l => l.trim()).filter(l => l);
    const indented = [];
    let indent = 0;
    const indentKw = new Set(["BEGIN", "CASE"]);
    const dedentKw = new Set(["END", "END CASE", "END IF", "END LOOP"]);
    const sameIndentKw = new Set(["SELECT","FROM","WHERE","ORDER BY","GROUP BY","HAVING","LIMIT","OFFSET","SET","VALUES","RETURNS","WITH","RETURNING"]);

    for (const line of lines) {
      const firstWord = line.split(/\s/)[0];
      const firstTwo = line.split(/\s/).slice(0, 2).join(" ");

      if (dedentKw.has(firstWord) || dedentKw.has(firstTwo)) indent = Math.max(0, indent - 1);

      if (sameIndentKw.has(firstWord) || sameIndentKw.has(firstTwo)) {
        indented.push("  ".repeat(indent) + line);
      } else if (firstWord === "AND" || firstWord === "OR") {
        indented.push("  ".repeat(indent) + "  " + line);
      } else if (firstWord === "ON") {
        indented.push("  ".repeat(indent) + "  " + line);
      } else if (firstWord === "JOIN" || firstTwo === "LEFT JOIN" || firstTwo === "RIGHT JOIN" || firstTwo === "INNER JOIN") {
        indented.push("  ".repeat(indent) + line);
      } else {
        indented.push("  ".repeat(indent + 1) + line);
      }

      if (indentKw.has(firstWord)) indent++;
    }

    res.json({ formatted: indented.join("\n") });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Autocomplete data — tables, columns, functions for a database
app.get("/api/servers/:id/sql/autocomplete", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const schema = req.query.schema || "public";

    const [tables, columns, funcs, schemas] = await Promise.all([
      pool.query(`SELECT schemaname AS schema, tablename AS name, 'table' AS type
        FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema','pg_toast')
        UNION ALL
        SELECT schemaname, viewname, 'view' FROM pg_views WHERE schemaname NOT IN ('pg_catalog','information_schema')
        UNION ALL
        SELECT n.nspname, c.relname, 'matview' FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind = 'm' AND n.nspname NOT IN ('pg_catalog','information_schema')
        ORDER BY schema, name`),
      pool.query(`SELECT c.table_schema AS schema, c.table_name, c.column_name, c.data_type, c.is_nullable,
        c.column_default, c.ordinal_position
        FROM information_schema.columns c
        WHERE c.table_schema NOT IN ('pg_catalog','information_schema')
        ORDER BY c.table_schema, c.table_name, c.ordinal_position`),
      pool.query(`SELECT n.nspname AS schema, p.proname AS name,
        pg_get_function_arguments(p.oid) AS args,
        pg_get_function_result(p.oid) AS returns,
        CASE p.prokind WHEN 'f' THEN 'function' WHEN 'p' THEN 'procedure' WHEN 'a' THEN 'aggregate' END AS type
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname NOT IN ('pg_catalog','information_schema')
        ORDER BY n.nspname, p.proname`),
      pool.query(`SELECT nspname AS name FROM pg_namespace
        WHERE nspname NOT IN ('pg_catalog','information_schema','pg_toast','pg_temp_1','pg_toast_temp_1')
        ORDER BY nspname`),
    ]);

    // Group columns by table
    const columnsByTable = {};
    for (const c of columns.rows) {
      const key = `${c.schema}.${c.table_name}`;
      if (!columnsByTable[key]) columnsByTable[key] = [];
      columnsByTable[key].push({ name: c.column_name, type: c.data_type, nullable: c.is_nullable === "YES", default: c.column_default });
    }

    res.json({
      tables: tables.rows,
      columns: columnsByTable,
      functions: funcs.rows,
      schemas: schemas.rows.map(s => s.name),
      keywords: ["SELECT","FROM","WHERE","JOIN","LEFT","RIGHT","INNER","FULL","CROSS","ON","AND","OR","NOT","IN","EXISTS","BETWEEN","LIKE","ILIKE","ORDER BY","GROUP BY","HAVING","LIMIT","OFFSET","INSERT","INTO","VALUES","UPDATE","SET","DELETE","CREATE","ALTER","DROP","TABLE","INDEX","VIEW","FUNCTION","PROCEDURE","TRIGGER","SEQUENCE","SCHEMA","EXTENSION","TYPE","GRANT","REVOKE","WITH","RECURSIVE","DISTINCT","AS","ASC","DESC","NULL","NOT NULL","DEFAULT","PRIMARY KEY","FOREIGN KEY","REFERENCES","UNIQUE","CHECK","CONSTRAINT","CASCADE","RESTRICT","IF EXISTS","IF NOT EXISTS","RETURNS","LANGUAGE","BEGIN","END","RETURN","DECLARE","VACUUM","ANALYZE","EXPLAIN","REINDEX"],
    });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Visual Query Builder — get table relationships (FK map)
app.get("/api/servers/:id/sql/relationships", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const schema = req.query.schema || "public";

    // Tables with columns
    const tables = await pool.query(`SELECT c.relname AS name,
      (SELECT json_agg(json_build_object('name', a.attname, 'type', pg_catalog.format_type(a.atttypid, a.atttypmod), 'pk',
        EXISTS(SELECT 1 FROM pg_constraint con WHERE con.conrelid = c.oid AND con.contype = 'p' AND a.attnum = ANY(con.conkey))
      ) ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped) AS columns
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r','p') AND n.nspname = $1 ORDER BY c.relname`, [schema]);

    // Foreign keys
    const fks = await pool.query(`SELECT
      c1.relname AS from_table, a1.attname AS from_column,
      c2.relname AS to_table, a2.attname AS to_column,
      con.conname AS constraint_name
    FROM pg_constraint con
    JOIN pg_class c1 ON c1.oid = con.conrelid
    JOIN pg_class c2 ON c2.oid = con.confrelid
    JOIN pg_namespace n ON n.oid = c1.relnamespace
    JOIN pg_attribute a1 ON a1.attrelid = c1.oid AND a1.attnum = ANY(con.conkey)
    JOIN pg_attribute a2 ON a2.attrelid = c2.oid AND a2.attnum = ANY(con.confkey)
    WHERE con.contype = 'f' AND n.nspname = $1
    ORDER BY c1.relname, con.conname`, [schema]);

    res.json({ tables: tables.rows, relationships: fks.rows, schema });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// ════════════════════════════════════════════
// SCHEMA COMPARE ENGINE
// ════════════════════════════════════════════

// Extract all DDL from live database grouped by object type
app.get("/api/servers/:id/schema/extract", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const schema = req.query.schema || "public";
    const objects = {};

    // 1. Tables — full DDL with columns, constraints, defaults, indexes
    const tables = await pool.query(`
      SELECT c.relname AS name,
        (SELECT string_agg(
          '    ' || a.attname || ' ' || pg_catalog.format_type(a.atttypid, a.atttypmod) ||
          CASE WHEN a.attnotnull THEN ' NOT NULL' ELSE '' END ||
          CASE WHEN d.adbin IS NOT NULL THEN ' DEFAULT ' || pg_get_expr(d.adbin, d.adrelid) ELSE '' END,
          E',\n' ORDER BY a.attnum
        ) FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped) AS columns,
        obj_description(c.oid) AS comment
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind = 'r' AND n.nspname = $1
      ORDER BY c.relname`, [schema]);

    for (const t of tables.rows) {
      // Get constraints
      const cons = await pool.query(`SELECT pg_get_constraintdef(oid, true) AS def, conname, contype
        FROM pg_constraint WHERE conrelid = (SELECT oid FROM pg_class WHERE relname = $1 AND relnamespace = (SELECT oid FROM pg_namespace WHERE nspname = $2))
        ORDER BY contype, conname`, [t.name, schema]);
      // Get indexes
      const idxs = await pool.query(`SELECT indexdef FROM pg_indexes WHERE tablename = $1 AND schemaname = $2 ORDER BY indexname`, [t.name, schema]);

      let ddl = `CREATE TABLE ${schema}.${t.name} (\n${t.columns || ''}`;
      if (cons.rows.length > 0) ddl += `,\n` + cons.rows.map(c => `    CONSTRAINT ${c.conname} ${c.def}`).join(`,\n`);
      ddl += `\n);`;
      if (idxs.rows.length > 0) ddl += `\n\n` + idxs.rows.map(i => i.indexdef + ";").join("\n");
      if (t.comment) ddl += `\n\nCOMMENT ON TABLE ${schema}.${t.name} IS '${t.comment.replace(/'/g, "''")}';`;

      if (!objects.tables) objects.tables = {};
      objects.tables[t.name] = ddl;
    }

    // 2. Functions & Procedures
    const funcs = await pool.query(`SELECT p.proname AS name, pg_get_functiondef(p.oid) AS ddl,
      CASE p.prokind WHEN 'f' THEN 'function' WHEN 'p' THEN 'procedure' WHEN 'a' THEN 'aggregate' END AS kind,
      pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = $1 AND p.prokind IN ('f','p')
    ORDER BY p.proname`, [schema]);
    objects.functions = {};
    for (const f of funcs.rows) {
      const key = f.args ? `${f.name}(${f.args})` : f.name;
      objects.functions[key] = f.ddl + ";";
    }

    // 3. Views
    const views = await pool.query(`SELECT viewname AS name,
      'CREATE OR REPLACE VIEW ' || schemaname || '.' || viewname || ' AS\n' || definition AS ddl
    FROM pg_views WHERE schemaname = $1 ORDER BY viewname`, [schema]);
    objects.views = {};
    for (const v of views.rows) objects.views[v.name] = v.ddl;

    // 4. Materialized Views
    const mviews = await pool.query(`SELECT c.relname AS name,
      'CREATE MATERIALIZED VIEW ' || n.nspname || '.' || c.relname || ' AS\n' || pg_get_viewdef(c.oid, true) || '\nWITH DATA;' AS ddl
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind = 'm' AND n.nspname = $1 ORDER BY c.relname`, [schema]);
    objects.materialized_views = {};
    for (const m of mviews.rows) objects.materialized_views[m.name] = m.ddl;

    // 5. Triggers
    const triggers = await pool.query(`SELECT tgname AS name, pg_get_triggerdef(t.oid, true) || ';' AS ddl,
      c.relname AS table_name
    FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE NOT t.tgisinternal AND n.nspname = $1 ORDER BY c.relname, tgname`, [schema]);
    objects.triggers = {};
    for (const tr of triggers.rows) objects.triggers[`${tr.table_name}.${tr.name}`] = tr.ddl;

    // 6. Sequences
    const seqs = await pool.query(`SELECT sequencename AS name,
      'CREATE SEQUENCE ' || schemaname || '.' || sequencename ||
      ' AS ' || data_type ||
      ' INCREMENT BY ' || increment_by ||
      ' MINVALUE ' || min_value ||
      ' MAXVALUE ' || max_value ||
      ' START WITH ' || start_value ||
      CASE WHEN cycle THEN ' CYCLE' ELSE ' NO CYCLE' END || ';' AS ddl
    FROM pg_sequences WHERE schemaname = $1 ORDER BY sequencename`, [schema]);
    objects.sequences = {};
    for (const s of seqs.rows) objects.sequences[s.name] = s.ddl;

    // 7. Extensions
    const exts = await pool.query(`SELECT extname AS name,
      'CREATE EXTENSION IF NOT EXISTS ' || extname || ' SCHEMA ' || n.nspname || ' VERSION ''' || extversion || ''';' AS ddl
    FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace ORDER BY extname`);
    objects.extensions = {};
    for (const e of exts.rows) objects.extensions[e.name] = e.ddl;

    // 8. Custom types (enums, composites)
    const types = await pool.query(`SELECT t.typname AS name,
      CASE t.typtype
        WHEN 'e' THEN 'CREATE TYPE ' || n.nspname || '.' || t.typname || ' AS ENUM (' ||
          (SELECT string_agg(quote_literal(e.enumlabel), ', ' ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid = t.oid) || ');'
        WHEN 'c' THEN 'CREATE TYPE ' || n.nspname || '.' || t.typname || ' AS (' ||
          (SELECT string_agg(a.attname || ' ' || pg_catalog.format_type(a.atttypid, a.atttypmod), ', ' ORDER BY a.attnum)
           FROM pg_attribute a WHERE a.attrelid = t.typrelid AND a.attnum > 0) || ');'
        ELSE '-- Type: ' || t.typname || ' (' || t.typtype || ')'
      END AS ddl
    FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = $1 AND t.typtype IN ('e','c') ORDER BY t.typname`, [schema]);
    objects.types = {};
    for (const tp of types.rows) objects.types[tp.name] = tp.ddl;

    // Count summary
    const counts = {};
    for (const [cat, objs] of Object.entries(objects)) counts[cat] = Object.keys(objs).length;

    res.json({ schema, objects, counts });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Compare project files against live database
app.post("/api/servers/:id/schema/compare", async (req, res) => {
  try {
    const { projectFiles, schema } = req.body;
    // projectFiles = { "tables/users.sql": "CREATE TABLE...", "functions/get_user.sql": "CREATE FUNCTION..." }
    if (!projectFiles) return res.status(400).json({ error: "No project files provided" });

    // Extract live schema
    const pool = getPool(req.params.id);
    const extractRes = await new Promise((resolve) => {
      // Reuse the extract endpoint logic
      const mockReq = { params: { id: req.params.id }, query: { schema: schema || "public" } };
      const mockRes = { json: resolve, status: () => ({ json: (e) => resolve({ error: e }) }) };
      // Inline extraction
      resolve(null);
    });

    // Simpler: call our own API internally
    const liveRes = await fetch(`http://localhost:${PORT}/api/servers/${req.params.id}/schema/extract?schema=${schema || "public"}`);
    const live = await liveRes.json();
    if (live.error) return res.status(400).json({ error: live.error });

    // Parse project files — detect object type from path or content
    const projectObjects = { tables: {}, functions: {}, views: {}, materialized_views: {}, triggers: {}, sequences: {}, extensions: {}, types: {} };

    for (const [filePath, content] of Object.entries(projectFiles)) {
      const upper = content.trim().toUpperCase();
      const nameMatch = content.match(/(?:CREATE\s+(?:OR\s+REPLACE\s+)?(?:TABLE|FUNCTION|PROCEDURE|VIEW|MATERIALIZED\s+VIEW|TRIGGER|SEQUENCE|EXTENSION|TYPE)\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:\w+\.)?)([\w]+)/i);
      const name = nameMatch ? nameMatch[1] : filePath.replace(/.*\//, "").replace(/\.sql$/i, "");

      // Categorize by content
      let category = "tables";
      if (upper.match(/CREATE\s+(OR\s+REPLACE\s+)?FUNCTION/)) category = "functions";
      else if (upper.match(/CREATE\s+(OR\s+REPLACE\s+)?PROCEDURE/)) category = "functions";
      else if (upper.match(/CREATE\s+MATERIALIZED\s+VIEW/)) category = "materialized_views";
      else if (upper.match(/CREATE\s+(OR\s+REPLACE\s+)?VIEW/)) category = "views";
      else if (upper.match(/CREATE\s+TRIGGER/)) category = "triggers";
      else if (upper.match(/CREATE\s+SEQUENCE/)) category = "sequences";
      else if (upper.match(/CREATE\s+EXTENSION/)) category = "extensions";
      else if (upper.match(/CREATE\s+TYPE/)) category = "types";
      else if (upper.match(/CREATE\s+TABLE/)) category = "tables";

      // Also try from folder path
      const folder = filePath.split("/")[0]?.toLowerCase() || "";
      if (folder.includes("function") || folder.includes("proc")) category = "functions";
      else if (folder.includes("view")) category = upper.includes("MATERIALIZED") ? "materialized_views" : "views";
      else if (folder.includes("trigger")) category = "triggers";
      else if (folder.includes("sequence")) category = "sequences";
      else if (folder.includes("extension")) category = "extensions";
      else if (folder.includes("type")) category = "types";
      else if (folder.includes("table")) category = "tables";

      // For functions, use name(args) as key if possible
      const funcMatch = content.match(/CREATE\s+(?:OR\s+REPLACE\s+)?(?:FUNCTION|PROCEDURE)\s+(?:\w+\.)?([\w]+)\s*\(([^)]*)\)/i);
      const key = funcMatch ? `${funcMatch[1]}(${funcMatch[2].replace(/\s+/g, " ").trim()})` : name;

      projectObjects[category][category === "functions" ? key : name] = content.trim();
    }

    // Compare each category
    const results = [];
    for (const category of Object.keys(projectObjects)) {
      const projObjs = projectObjects[category];
      const liveObjs = live.objects[category] || {};
      const allNames = new Set([...Object.keys(projObjs), ...Object.keys(liveObjs)]);

      for (const name of allNames) {
        const inProject = name in projObjs;
        const inLive = name in liveObjs;
        const projDDL = projObjs[name] || "";
        const liveDDL = liveObjs[name] || "";

        // Normalize for comparison (trim whitespace, remove comments, normalize case for structure)
        const normalize = (s) => s.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ").replace(/\s*;\s*$/, "").trim();
        const projNorm = normalize(projDDL);
        const liveNorm = normalize(liveDDL);

        let status;
        if (inProject && inLive) {
          status = projNorm.toLowerCase() === liveNorm.toLowerCase() ? "identical" : "modified";
        } else if (inProject && !inLive) {
          status = "project_only"; // exists in Git, missing from live DB
        } else {
          status = "server_only"; // exists in live DB, missing from Git
        }

        results.push({
          category,
          name,
          status,
          projectDDL: projDDL || null,
          serverDDL: liveDDL || null,
        });
      }
    }

    // Sort: modified first, then project_only, server_only, identical last
    const statusOrder = { modified: 0, project_only: 1, server_only: 2, identical: 3 };
    results.sort((a, b) => (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9) || a.category.localeCompare(b.category) || a.name.localeCompare(b.name));

    const summary = {
      total: results.length,
      identical: results.filter(r => r.status === "identical").length,
      modified: results.filter(r => r.status === "modified").length,
      project_only: results.filter(r => r.status === "project_only").length,
      server_only: results.filter(r => r.status === "server_only").length,
    };

    res.json({ results, summary, schema: schema || "public" });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Export live schema as project files structure
app.get("/api/servers/:id/schema/export-project", async (req, res) => {
  try {
    const schema = req.query.schema || "public";
    const liveRes = await fetch(`http://localhost:${PORT}/api/servers/${req.params.id}/schema/extract?schema=${schema}`);
    const live = await liveRes.json();
    if (live.error) return res.status(400).json({ error: live.error });

    const files = {};
    const folderMap = { tables: "tables", functions: "functions", views: "views", materialized_views: "materialized_views", triggers: "triggers", sequences: "sequences", extensions: "extensions", types: "types" };

    for (const [category, objs] of Object.entries(live.objects)) {
      const folder = folderMap[category] || category;
      for (const [name, ddl] of Object.entries(objs)) {
        const safeName = name.replace(/[^a-zA-Z0-9_]/g, "_");
        files[`${folder}/${safeName}.sql`] = ddl;
      }
    }

    res.json({ files, counts: live.counts, schema });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Generate DDL scripts for all FDW objects
app.get("/api/servers/:id/fdw/generate-ddl", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const scripts = [];

    // 1. FDW extensions
    const exts = await pool.query(`SELECT fdwname FROM pg_foreign_data_wrapper WHERE fdwname NOT IN ('dblink_fdw')`);
    for (const e of exts.rows) scripts.push(`-- Extension\nCREATE EXTENSION IF NOT EXISTS ${e.fdwname};`);

    // 2. Foreign servers
    const srvs = await pool.query(`SELECT s.srvname, f.fdwname,
      array_to_string(array(SELECT option_name||' '||quote_literal(option_value) FROM pg_options_to_table(s.srvoptions)), ', ') AS opts
    FROM pg_foreign_server s JOIN pg_foreign_data_wrapper f ON f.oid = s.srvfdw`);
    for (const s of srvs.rows) {
      scripts.push(`CREATE SERVER IF NOT EXISTS ${s.srvname} FOREIGN DATA WRAPPER ${s.fdwname}${s.opts ? '\n    OPTIONS (' + s.opts + ')' : ''};`);
    }

    // 3. User mappings (passwords masked)
    const maps = await pool.query(`SELECT um.umuser::regrole AS local_user, s.srvname,
      array_to_string(array(SELECT option_name||' '||CASE WHEN option_name='password' THEN '''<PASSWORD>''' ELSE quote_literal(option_value) END FROM pg_options_to_table(um.umoptions)), ', ') AS opts
    FROM pg_user_mapping um JOIN pg_foreign_server s ON s.oid = um.umserver`);
    for (const m of maps.rows) {
      scripts.push(`CREATE USER MAPPING IF NOT EXISTS FOR ${m.local_user} SERVER ${m.srvname}${m.opts ? '\n    OPTIONS (' + m.opts + ')' : ''};`);
    }

    // 4. Foreign tables — full DDL with column options, collation, NOT NULL
    const tables = await pool.query(`SELECT
      'CREATE FOREIGN TABLE IF NOT EXISTS ' ||
      quote_ident(n.nspname) || '.' || quote_ident(c.relname) || E'(\\n' ||
      string_agg(
        '    ' || quote_ident(a.attname) || ' ' ||
        pg_catalog.format_type(a.atttypid, a.atttypmod) ||
        CASE WHEN a.attfdwoptions IS NOT NULL AND array_length(a.attfdwoptions, 1) > 0
          THEN ' OPTIONS (' || (SELECT string_agg(split_part(opt,'=',1)||' '||quote_literal(split_part(opt,'=',2)), ', ') FROM unnest(a.attfdwoptions) AS opt) || ')'
          ELSE '' END ||
        CASE WHEN pg_catalog.format_type(a.atttypid, a.atttypmod) ILIKE '%character varying%'
              OR pg_catalog.format_type(a.atttypid, a.atttypmod) ILIKE '%text%'
              OR pg_catalog.format_type(a.atttypid, a.atttypmod) ILIKE '%char%'
          THEN ' COLLATE pg_catalog."default"' ELSE '' END ||
        CASE WHEN a.attnotnull THEN ' NOT NULL' ELSE '' END,
        E',\\n' ORDER BY a.attnum
      ) || E'\\n)\\n    SERVER ' || quote_ident(s.srvname) || E'\\n' ||
      CASE WHEN ft.ftoptions IS NOT NULL
        THEN '    OPTIONS (' || (SELECT string_agg(split_part(opt,'=',1)||' '||quote_literal(split_part(opt,'=',2)), ', ') FROM unnest(ft.ftoptions) AS opt) || ');'
        ELSE ';' END AS create_script
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_foreign_table ft ON ft.ftrelid = c.oid
    JOIN pg_foreign_server s ON s.oid = ft.ftserver
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    WHERE c.relkind = 'f'
    GROUP BY n.nspname, c.relname, s.srvname, ft.ftoptions
    ORDER BY n.nspname, c.relname`);
    for (const t of tables.rows) scripts.push(t.create_script);

    const srv = servers.find(s => s.id === req.params.id);
    const fullScript = `-- ════════════════════════════════════════════════════
-- FDW DDL Script — Generated by DBA Coworker
-- Server: ${srv?.name || 'unknown'} (${srv?.host}:${srv?.port}/${srv?.database})
-- Generated: ${new Date().toISOString()}
-- Objects: ${exts.rows.length} FDWs, ${srvs.rows.length} servers, ${maps.rows.length} mappings, ${tables.rows.length} tables
-- ════════════════════════════════════════════════════\n\n${scripts.join('\n\n')}`;

    res.json({ ddl: fullScript, counts: { fdws: exts.rows.length, servers: srvs.rows.length, mappings: maps.rows.length, tables: tables.rows.length } });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Import foreign schema (bulk import tables from remote)
app.post("/api/servers/:id/fdw/import-schema", async (req, res) => {
  try {
    const { remoteSchema, server, localSchema, limitTo } = req.body;
    if (!remoteSchema || !server) return res.status(400).json({ error: "Remote schema and server required" });
    const pool = getPool(req.params.id);
    const local = localSchema || "public";
    const limitStr = limitTo ? ` LIMIT TO (${limitTo})` : "";
    const sql = `IMPORT FOREIGN SCHEMA ${remoteSchema}${limitStr} FROM SERVER ${server} INTO ${local}`;
    await pool.query(sql);
    res.json({ success: true, sql });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// === Bulk Fleet Status ===
app.get("/api/fleet/status", async (req, res) => {
  const results = [];
  for (const server of servers) {
    try {
      const pool = getPool(server.id);
      const start = Date.now();
      const r = await pool.query("SELECT version(), pg_database_size(current_database()) AS db_bytes, (SELECT count(*) FROM pg_stat_activity) AS conns");
      results.push({
        id: server.id, name: server.name, group: server.group, color: server.color,
        status: "online", latency: Date.now() - start,
        version: r.rows[0].version.match(/PostgreSQL (\d+\.\d+)/)?.[1] || "?",
        dbSize: r.rows[0].db_bytes, connections: parseInt(r.rows[0].conns),
      });
    } catch (err) {
      results.push({ id: server.id, name: server.name, group: server.group, color: server.color, status: "offline", error: err.message });
    }
  }
  res.json(results);
});

// Serve frontend in production
app.use(express.static(path.join(__dirname, "../frontend/dist")));

// ─── In-Memory Stores ───
const metricsHistory = {};   // serverId -> [{ts, connections, active, idle_txn, cache_hit, tps, locks}]
const queryHistory = {};     // serverId -> [{ts, sql, duration, rows, error}]
const HISTORY_FILE = path.join(__dirname, "query_history.json");

function loadQueryHistory() {
  try { if (fs.existsSync(HISTORY_FILE)) return JSON.parse(fs.readFileSync(HISTORY_FILE, "utf8")); } catch(e) {}
  return {};
}
function saveQueryHistory() {
  try { fs.writeFileSync(HISTORY_FILE, JSON.stringify(queryHistory, null, 2)); } catch(e) {}
}
Object.assign(queryHistory, loadQueryHistory());

// === Time-Series Metrics (for real-time graphs) ===
app.get("/api/servers/:id/metrics", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const r = await pool.query(`SELECT
      (SELECT count(*) FROM pg_stat_activity WHERE backend_type = 'client backend') AS connections,
      (SELECT count(*) FROM pg_stat_activity WHERE state = 'active' AND backend_type = 'client backend') AS active,
      (SELECT count(*) FROM pg_stat_activity WHERE state = 'idle in transaction') AS idle_txn,
      (SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock') AS locks,
      (SELECT round(100.0 * sum(blks_hit) / NULLIF(sum(blks_hit + blks_read), 0), 2) FROM pg_stat_database) AS cache_hit,
      (SELECT sum(xact_commit + xact_rollback) FROM pg_stat_database) AS total_xacts,
      (SELECT sum(tup_inserted + tup_updated + tup_deleted) FROM pg_stat_database) AS total_writes,
      (SELECT sum(tup_returned) FROM pg_stat_database) AS total_reads`);
    const m = r.rows[0];
    const id = req.params.id;
    if (!metricsHistory[id]) metricsHistory[id] = [];
    const prev = metricsHistory[id][metricsHistory[id].length - 1];
    const tps = prev ? Math.max(0, (parseInt(m.total_xacts) - prev.raw_xacts)) : 0;
    const writes_s = prev ? Math.max(0, (parseInt(m.total_writes) - prev.raw_writes)) : 0;
    const point = {
      ts: Date.now(), connections: parseInt(m.connections), active: parseInt(m.active),
      idle_txn: parseInt(m.idle_txn), locks: parseInt(m.locks),
      cache_hit: parseFloat(m.cache_hit) || 0, tps, writes_s,
      raw_xacts: parseInt(m.total_xacts), raw_writes: parseInt(m.total_writes), raw_reads: parseInt(m.total_reads),
    };
    metricsHistory[id].push(point);
    if (metricsHistory[id].length > 120) metricsHistory[id] = metricsHistory[id].slice(-120); // Keep 20 min at 10s
    res.json({ current: point, history: metricsHistory[id] });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// === Query History ===
app.get("/api/servers/:id/history", (req, res) => {
  res.json(queryHistory[req.params.id] || []);
});

app.post("/api/servers/:id/history", (req, res) => {
  const { sql, duration, rowCount, error } = req.body;
  const id = req.params.id;
  if (!queryHistory[id]) queryHistory[id] = [];
  queryHistory[id].unshift({ ts: Date.now(), sql, duration, rowCount, error: error || null });
  if (queryHistory[id].length > 100) queryHistory[id] = queryHistory[id].slice(0, 100);
  saveQueryHistory();
  res.json({ ok: true });
});

app.delete("/api/servers/:id/history", (req, res) => {
  queryHistory[req.params.id] = [];
  saveQueryHistory();
  res.json({ ok: true });
});

// === Multi-Database Browser ===
app.get("/api/servers/:id/databases", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const r = await pool.query(`SELECT datname, pg_size_pretty(pg_database_size(datname)) AS size,
      datallowconn AS connectable FROM pg_database WHERE datname NOT IN ('template0') ORDER BY datname`);
    res.json(r.rows);
  } catch (err) { res.status(400).json({ error: err.message }); }
});

app.post("/api/servers/:id/switch-db", (req, res) => {
  const { database } = req.body;
  const idx = servers.findIndex(s => s.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "Server not found" });
  destroyPool(req.params.id);
  servers[idx].database = database;
  saveServers(servers);
  res.json({ ok: true, database });
});

// === EXPLAIN ANALYZE Formatter ===
app.post("/api/servers/:id/explain", async (req, res) => {
  try {
    const { sql } = req.body;
    if (!sql) return res.status(400).json({ error: "No SQL" });
    const upper = sql.toUpperCase().trim();
    if (!upper.startsWith("SELECT") && !upper.startsWith("WITH") && !upper.startsWith("INSERT") &&
        !upper.startsWith("UPDATE") && !upper.startsWith("DELETE"))
      return res.status(400).json({ error: "Only SELECT/INSERT/UPDATE/DELETE can be explained" });
    const pool = getPool(req.params.id);
    const start = Date.now();
    const r = await pool.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql}`);
    const plan = r.rows[0]["QUERY PLAN"];
    // Also get TEXT format for display
    const r2 = await pool.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) ${sql}`);
    const textPlan = r2.rows.map(row => row["QUERY PLAN"]).join("\n");
    res.json({ plan, textPlan, duration: Date.now() - start });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// === Health Check Report ===
app.get("/api/servers/:id/health-report", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const checks = [];

    // 1. Cache hit ratio
    const c1 = await pool.query(`SELECT round(100.0*sum(blks_hit)/NULLIF(sum(blks_hit+blks_read),0),2) AS v FROM pg_stat_database`);
    const cacheHit = parseFloat(c1.rows[0].v) || 0;
    checks.push({ name: "Cache Hit Ratio", value: `${cacheHit}%`, status: cacheHit >= 99 ? "good" : cacheHit >= 95 ? "warning" : "critical", detail: cacheHit < 95 ? "Increase shared_buffers" : "" });

    // 2. Connection usage
    const c2 = await pool.query(`SELECT count(*)::int AS used, current_setting('max_connections')::int AS max FROM pg_stat_activity`);
    const connPct = Math.round(c2.rows[0].used / c2.rows[0].max * 100);
    checks.push({ name: "Connection Usage", value: `${c2.rows[0].used}/${c2.rows[0].max} (${connPct}%)`, status: connPct < 70 ? "good" : connPct < 85 ? "warning" : "critical", detail: connPct > 80 ? "Consider PgBouncer" : "" });

    // 3. Idle in transaction
    const c3 = await pool.query(`SELECT count(*)::int AS v FROM pg_stat_activity WHERE state='idle in transaction'`);
    checks.push({ name: "Idle in Transaction", value: c3.rows[0].v, status: c3.rows[0].v == 0 ? "good" : c3.rows[0].v <= 3 ? "warning" : "critical", detail: c3.rows[0].v > 0 ? "Set idle_in_transaction_session_timeout" : "" });

    // 4. Replication slots
    const c4 = await pool.query(`SELECT count(*)::int AS total, count(*) FILTER(WHERE NOT active)::int AS inactive FROM pg_replication_slots`);
    checks.push({ name: "Replication Slots", value: `${c4.rows[0].inactive} inactive / ${c4.rows[0].total} total`, status: c4.rows[0].inactive == 0 ? "good" : "critical", detail: c4.rows[0].inactive > 0 ? "Drop inactive slots to prevent WAL bloat" : "" });

    // 5. Deadlocks
    const c5 = await pool.query(`SELECT sum(deadlocks)::int AS v FROM pg_stat_database`);
    checks.push({ name: "Deadlocks (cumulative)", value: c5.rows[0].v, status: c5.rows[0].v == 0 ? "good" : "warning", detail: c5.rows[0].v > 0 ? "Review transaction ordering" : "" });

    // 6. Bloated tables
    const c6 = await pool.query(`SELECT count(*)::int AS v FROM pg_stat_user_tables WHERE n_dead_tup > 10000`);
    checks.push({ name: "Bloated Tables (>10k dead)", value: c6.rows[0].v, status: c6.rows[0].v == 0 ? "good" : c6.rows[0].v <= 3 ? "warning" : "critical", detail: c6.rows[0].v > 0 ? "Run VACUUM on affected tables" : "" });

    // 7. Long running queries
    const c7 = await pool.query(`SELECT count(*)::int AS v FROM pg_stat_activity WHERE state='active' AND query_start < now()-interval '5 minutes' AND backend_type='client backend'`);
    checks.push({ name: "Long Queries (>5min)", value: c7.rows[0].v, status: c7.rows[0].v == 0 ? "good" : "warning", detail: c7.rows[0].v > 0 ? "Review with pg_stat_activity" : "" });

    // 8. Uptime
    const c8 = await pool.query(`SELECT now() - pg_postmaster_start_time() AS uptime, pg_postmaster_start_time() AS started`);
    checks.push({ name: "Server Uptime", value: c8.rows[0].uptime, status: "info", detail: `Started: ${c8.rows[0].started}` });

    const score = Math.round(checks.filter(c => c.status !== "info").reduce((a, c) => a + (c.status === "good" ? 100 : c.status === "warning" ? 50 : 0), 0) / checks.filter(c => c.status !== "info").length);
    res.json({ score, checks, timestamp: new Date().toISOString() });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// ════════════════════════════════════════════
// AI COWORKER ENGINE — Claude-powered DBA
// ════════════════════════════════════════════

const API_KEY_FILE = path.join(__dirname, "api_key.json");

function loadApiKey() {
  try { if (fs.existsSync(API_KEY_FILE)) return JSON.parse(fs.readFileSync(API_KEY_FILE, "utf8")).key; } catch(e) {}
  return "";
}
function saveApiKey(key) {
  fs.writeFileSync(API_KEY_FILE, JSON.stringify({ key }, null, 2));
}
let claudeApiKey = loadApiKey();

app.get("/api/ai/key-status", (req, res) => {
  res.json({ configured: !!claudeApiKey, masked: claudeApiKey ? claudeApiKey.slice(0, 12) + "..." : "" });
});

app.post("/api/ai/key", (req, res) => {
  const { key } = req.body;
  if (!key || !key.startsWith("sk-ant-")) return res.status(400).json({ error: "Invalid key format" });
  claudeApiKey = key;
  saveApiKey(key);
  res.json({ ok: true });
});

// ─── Server Context Collector ───
async function collectServerContext(serverId) {
  const pool = getPool(serverId);
  const server = servers.find(s => s.id === serverId);
  const ctx = { server: `${server?.name} (${server?.host}:${server?.port}/${server?.database})` };
  try {
    const [ver, overview, conns, dbs, bloat, repl, settings, extensions] = await Promise.all([
      pool.query("SELECT version(), pg_size_pretty(pg_database_size(current_database())) AS db_size, current_database() AS db, pg_is_in_recovery() AS standby").catch(() => ({ rows: [] })),
      pool.query("SELECT count(*) AS total, count(*) FILTER(WHERE state='active') AS active, count(*) FILTER(WHERE state='idle in transaction') AS idle_txn, count(*) FILTER(WHERE wait_event_type='Lock') AS locks FROM pg_stat_activity WHERE backend_type='client backend'").catch(() => ({ rows: [] })),
      pool.query("SELECT state, count(*) AS c FROM pg_stat_activity WHERE backend_type='client backend' GROUP BY state").catch(() => ({ rows: [] })),
      pool.query("SELECT datname, pg_size_pretty(pg_database_size(datname)) AS size FROM pg_database WHERE datname NOT IN ('template0','template1') ORDER BY pg_database_size(datname) DESC LIMIT 10").catch(() => ({ rows: [] })),
      pool.query("SELECT schemaname||'.'||relname AS t, n_live_tup AS live, n_dead_tup AS dead, round(100.0*n_dead_tup/NULLIF(n_live_tup+n_dead_tup,0),1) AS pct, pg_size_pretty(pg_relation_size(relid)) AS sz FROM pg_stat_user_tables WHERE n_dead_tup > 100 ORDER BY n_dead_tup DESC LIMIT 10").catch(() => ({ rows: [] })),
      pool.query("SELECT slot_name, active, wal_status, pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)) AS retained FROM pg_replication_slots").catch(() => ({ rows: [] })),
      pool.query("SELECT name, setting, unit FROM pg_settings WHERE name IN ('shared_buffers','work_mem','effective_cache_size','max_connections','wal_level','idle_in_transaction_session_timeout','log_min_duration_statement','random_page_cost','effective_io_concurrency','maintenance_work_mem')").catch(() => ({ rows: [] })),
      pool.query("SELECT extname, extversion FROM pg_extension ORDER BY extname").catch(() => ({ rows: [] })),
    ]);
    if (ver.rows[0]) ctx.version = ver.rows[0].version;
    if (ver.rows[0]) ctx.dbSize = ver.rows[0].db_size;
    if (ver.rows[0]) ctx.database = ver.rows[0].db;
    if (ver.rows[0]) ctx.standby = ver.rows[0].standby;
    if (overview.rows[0]) ctx.connections = overview.rows[0];
    ctx.connectionsByState = conns.rows;
    ctx.databases = dbs.rows;
    ctx.bloatedTables = bloat.rows;
    ctx.replicationSlots = repl.rows;
    ctx.settings = settings.rows;
    ctx.extensions = extensions.rows;
  } catch (err) { ctx.error = err.message; }
  return ctx;
}

// ─── Claude API Call Helper ───
async function callClaude(systemPrompt, userMessage, maxTokens = 4096) {
  if (!claudeApiKey) throw new Error("API key not configured. Go to ⚙ AI Settings to add your Anthropic API key.");
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": claudeApiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: "claude-sonnet-4-20250514", max_tokens: maxTokens, system: systemPrompt, messages: [{ role: "user", content: userMessage }] }),
  });
  const data = await r.json();
  if (data.error) throw new Error(data.error.message || "Claude API error");
  return data.content?.map(b => b.text || "").join("\n") || "No response";
}

// ─── AI Chat (with live server context) ───
app.post("/api/servers/:id/ai/chat", async (req, res) => {
  try {
    const { message, history } = req.body;
    const ctx = await collectServerContext(req.params.id);
    const system = `You are DBA Coworker — an expert PostgreSQL DBA coworker with 20+ years of experience. You have direct access to the user's live PostgreSQL server data shown below. You help with monitoring, optimization, troubleshooting, and all DBA tasks.

LIVE SERVER CONTEXT:
${JSON.stringify(ctx, null, 2)}

Rules:
- Reference the LIVE data above when answering — don't give generic advice.
- Provide specific, actionable SQL commands ready to copy-paste.
- Include exact table names, settings values, and server details from the context.
- For config changes, specify the exact parameter and value.
- Flag critical issues proactively (inactive slots, high bloat, bad settings).
- Consider PCI DSS compliance for banking/financial workloads.
- Be direct and opinionated — recommend the best approach clearly.`;

    const messages = [];
    if (history) {
      for (const h of history.slice(-10)) {
        messages.push({ role: h.role, content: h.content });
      }
    }
    messages.push({ role: "user", content: message });

    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": claudeApiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: "claude-sonnet-4-20250514", max_tokens: 4096, system, messages }),
    });
    const data = await r.json();
    if (data.error) throw new Error(data.error.message);
    res.json({ response: data.content?.map(b => b.text || "").join("\n") || "No response" });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// ─── Query Optimizer ───
app.post("/api/servers/:id/ai/optimize", async (req, res) => {
  try {
    const { sql } = req.body;
    const pool = getPool(req.params.id);
    let explainText = "";
    try {
      const ex = await pool.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) ${sql}`);
      explainText = ex.rows.map(r => r["QUERY PLAN"]).join("\n");
    } catch(e) { explainText = `Could not EXPLAIN: ${e.message}`; }

    // Get table schemas
    const tables = sql.match(/(?:FROM|JOIN|INTO|UPDATE)\s+(\w+(?:\.\w+)?)/gi)?.map(m => m.split(/\s+/).pop()) || [];
    let schemas = "";
    for (const t of tables.slice(0, 5)) {
      try {
        const s = await pool.query(`SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = $1 ORDER BY ordinal_position`, [t.split(".").pop()]);
        const idx = await pool.query(`SELECT indexname, indexdef FROM pg_indexes WHERE tablename = $1`, [t.split(".").pop()]);
        schemas += `\n-- Table: ${t}\n-- Columns: ${s.rows.map(c => `${c.column_name} ${c.data_type}`).join(", ")}\n-- Indexes: ${idx.rows.map(i => i.indexdef).join("; ") || "NONE"}\n`;
      } catch(e) {}
    }

    const response = await callClaude(
      `You are an expert PostgreSQL query optimizer. Analyze the query, its EXPLAIN plan, and table schemas. Provide: 1) Optimized version of the query, 2) Index recommendations (CREATE INDEX statements), 3) Explanation of what changed and why. Format with clear sections using markdown code blocks for SQL.`,
      `Original query:\n\`\`\`sql\n${sql}\n\`\`\`\n\nEXPLAIN ANALYZE output:\n\`\`\`\n${explainText}\n\`\`\`\n\nTable schemas:\n${schemas}`
    );
    res.json({ response, explain: explainText });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// ─── Natural Language SQL Generator ───
app.post("/api/servers/:id/ai/generate-sql", async (req, res) => {
  try {
    const { prompt } = req.body;
    const pool = getPool(req.params.id);
    const tablesRes = await pool.query(`SELECT schemaname||'.'||relname AS t, pg_size_pretty(pg_relation_size(relid)) AS sz FROM pg_stat_user_tables ORDER BY relname LIMIT 30`);
    const tables = tablesRes.rows;

    let schemaInfo = "";
    for (const t of tables.slice(0, 15)) {
      try {
        const cols = await pool.query(`SELECT column_name, data_type FROM information_schema.columns WHERE table_schema||'.'||table_name = $1 ORDER BY ordinal_position`, [t.t]);
        schemaInfo += `${t.t} (${t.sz}): ${cols.rows.map(c => `${c.column_name} ${c.data_type}`).join(", ")}\n`;
      } catch(e) {}
    }

    const response = await callClaude(
      `You are a PostgreSQL SQL generator. Given the user's request and the available database schema, generate production-ready SQL. Output ONLY the SQL in a code block, followed by a brief explanation. Use best practices, proper CTEs, explicit column names. The user's database has these tables:\n\n${schemaInfo}`,
      prompt
    );
    res.json({ response });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// ─── Auto-Fix Detection Engine ───
app.get("/api/servers/:id/ai/auto-detect", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const issues = [];

    // 1. Bloated tables
    const bloat = await pool.query(`SELECT schemaname||'.'||relname AS t, n_dead_tup AS dead, round(100.0*n_dead_tup/NULLIF(n_live_tup+n_dead_tup,0),1) AS pct FROM pg_stat_user_tables WHERE n_dead_tup > 5000 ORDER BY n_dead_tup DESC LIMIT 10`);
    for (const r of bloat.rows) {
      issues.push({ id: `bloat-${r.t}`, type: "bloat", severity: parseFloat(r.pct) > 30 ? "critical" : "warning", title: `Table ${r.t} has ${parseInt(r.dead).toLocaleString()} dead tuples (${r.pct}%)`, fix: { action: "vacuum", table: r.t, label: `VACUUM ANALYZE ${r.t}` } });
    }

    // 2. Idle in transaction
    const idle = await pool.query(`SELECT pid, usename, datname, extract(epoch from now()-xact_start)::int AS secs, left(query,80) AS q FROM pg_stat_activity WHERE state='idle in transaction' AND xact_start < now()-interval '5 minutes'`);
    for (const r of idle.rows) {
      issues.push({ id: `idle-${r.pid}`, type: "idle_txn", severity: r.secs > 600 ? "critical" : "warning", title: `PID ${r.pid} idle in transaction for ${Math.round(r.secs/60)}min (${r.usename}@${r.datname})`, detail: r.q, fix: { action: "kill", pid: r.pid, label: `Terminate PID ${r.pid}` } });
    }

    // 3. Inactive replication slots
    const slots = await pool.query(`SELECT slot_name, pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)) AS retained FROM pg_replication_slots WHERE NOT active`);
    for (const r of slots.rows) {
      issues.push({ id: `slot-${r.slot_name}`, type: "repl_slot", severity: "critical", title: `Inactive slot "${r.slot_name}" retaining ${r.retained} of WAL`, fix: { action: "sql", sql: `SELECT pg_drop_replication_slot('${r.slot_name}');`, label: `Drop slot ${r.slot_name}` } });
    }

    // 4. Long-running queries
    const longQ = await pool.query(`SELECT pid, usename, extract(epoch from now()-query_start)::int AS secs, left(query,80) AS q FROM pg_stat_activity WHERE state='active' AND query_start < now()-interval '5 minutes' AND backend_type='client backend'`);
    for (const r of longQ.rows) {
      issues.push({ id: `long-${r.pid}`, type: "long_query", severity: r.secs > 600 ? "critical" : "warning", title: `Query running ${Math.round(r.secs/60)}min on PID ${r.pid} (${r.usename})`, detail: r.q, fix: { action: "kill", pid: r.pid, label: `Cancel PID ${r.pid}` } });
    }

    // 5. Lock waits
    const lockWaits = await pool.query(`SELECT count(*)::int AS c FROM pg_stat_activity WHERE wait_event_type='Lock'`);
    if (lockWaits.rows[0]?.c > 3) {
      issues.push({ id: "locks", type: "locks", severity: "warning", title: `${lockWaits.rows[0].c} sessions waiting for locks`, fix: { action: "tab", tab: "locks", label: "View Lock Chains" } });
    }

    // 6. Config issues
    const cfg = await pool.query(`SELECT name, setting FROM pg_settings WHERE name IN ('idle_in_transaction_session_timeout','log_min_duration_statement','random_page_cost','effective_io_concurrency')`);
    for (const r of cfg.rows) {
      if (r.name === "idle_in_transaction_session_timeout" && r.setting === "0") {
        issues.push({ id: "cfg-idle-timeout", type: "config", severity: "warning", title: "idle_in_transaction_session_timeout is disabled (0)", fix: { action: "sql", sql: "ALTER SYSTEM SET idle_in_transaction_session_timeout = '5min'; SELECT pg_reload_conf();", label: "Set to 5min" } });
      }
      if (r.name === "log_min_duration_statement" && r.setting === "-1") {
        issues.push({ id: "cfg-log", type: "config", severity: "info", title: "Slow query logging is disabled", fix: { action: "sql", sql: "ALTER SYSTEM SET log_min_duration_statement = 500; SELECT pg_reload_conf();", label: "Enable (>500ms)" } });
      }
    }

    // 7. Unused indexes (>1MB, 0 scans)
    const unused = await pool.query(`SELECT schemaname||'.'||relname AS t, indexrelname AS idx, pg_size_pretty(pg_relation_size(indexrelid)) AS sz FROM pg_stat_user_indexes WHERE idx_scan = 0 AND pg_relation_size(indexrelid) > 1048576 ORDER BY pg_relation_size(indexrelid) DESC LIMIT 5`);
    for (const r of unused.rows) {
      issues.push({ id: `unused-${r.idx}`, type: "unused_idx", severity: "info", title: `Unused index "${r.idx}" on ${r.t} (${r.sz})`, fix: { action: "sql", sql: `DROP INDEX CONCURRENTLY ${r.idx};`, label: `Drop ${r.idx}` } });
    }

    issues.sort((a, b) => { const s = { critical: 0, warning: 1, info: 2 }; return (s[a.severity] ?? 3) - (s[b.severity] ?? 3); });
    res.json({ issues, timestamp: new Date().toISOString() });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// ─── Execute Auto-Fix ───
app.post("/api/servers/:id/ai/fix", async (req, res) => {
  try {
    const { fix } = req.body;
    const pool = getPool(req.params.id);
    const start = Date.now();
    if (fix.action === "vacuum") {
      await pool.query(`VACUUM ANALYZE ${fix.table}`);
    } else if (fix.action === "kill") {
      await pool.query(`SELECT pg_terminate_backend($1)`, [fix.pid]);
    } else if (fix.action === "sql") {
      await pool.query(fix.sql);
    }
    res.json({ success: true, duration: Date.now() - start });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// ─── Incident Playbook Generator ───
app.post("/api/servers/:id/ai/playbook", async (req, res) => {
  try {
    const { incident } = req.body;
    const ctx = await collectServerContext(req.params.id);
    const response = await callClaude(
      `You are an expert PostgreSQL DBA. Generate a step-by-step incident resolution playbook. Include: 1) Diagnosis steps with exact SQL queries, 2) Root cause analysis, 3) Immediate fix, 4) Long-term prevention, 5) Monitoring to add. Use the live server context for specific details. Format with numbered steps and SQL code blocks.`,
      `Incident: ${incident}\n\nLive Server Context:\n${JSON.stringify(ctx, null, 2)}`
    );
    res.json({ response });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// ─── Migration Helper ───
app.post("/api/servers/:id/ai/migration", async (req, res) => {
  try {
    const { description } = req.body;
    const pool = getPool(req.params.id);
    const tables = await pool.query(`SELECT schemaname||'.'||relname AS t FROM pg_stat_user_tables ORDER BY relname LIMIT 30`);
    let schema = "";
    for (const t of tables.rows.slice(0, 10)) {
      try {
        const cols = await pool.query(`SELECT column_name, data_type, column_default, is_nullable FROM information_schema.columns WHERE table_schema||'.'||table_name = $1 ORDER BY ordinal_position`, [t.t]);
        schema += `${t.t}: ${cols.rows.map(c => `${c.column_name} ${c.data_type}${c.is_nullable === "NO" ? " NOT NULL" : ""}${c.column_default ? ` DEFAULT ${c.column_default}` : ""}`).join(", ")}\n`;
      } catch(e) {}
    }
    const response = await callClaude(
      `You are a PostgreSQL migration expert. Generate safe, production-ready migration SQL. Include: 1) Pre-migration checks, 2) Migration SQL (ALTER TABLE, etc.), 3) Rollback SQL, 4) Post-migration verification. Always use IF EXISTS/IF NOT EXISTS, CONCURRENTLY where possible. Consider lock impact on production.`,
      `Migration request: ${description}\n\nCurrent schema:\n${schema}`
    );
    res.json({ response });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// ─── Documentation Generator ───
app.post("/api/servers/:id/ai/documentation", async (req, res) => {
  try {
    const { type } = req.body; // "runbook", "architecture", "disaster_recovery"
    const ctx = await collectServerContext(req.params.id);
    const prompts = {
      runbook: "Generate a comprehensive operational runbook for this PostgreSQL server. Include: daily checks, weekly maintenance, monthly reviews, emergency procedures, escalation matrix, monitoring queries, and common issue resolution steps.",
      architecture: "Generate an architecture documentation for this PostgreSQL setup. Include: server specifications, database inventory, replication topology, extensions in use, connection patterns, backup strategy assessment, and capacity analysis.",
      disaster_recovery: "Generate a disaster recovery plan for this PostgreSQL server. Include: RPO/RTO targets, backup verification steps, point-in-time recovery procedure, failover steps, replication rebuild, and post-recovery checklist.",
    };
    const response = await callClaude(
      "You are a senior PostgreSQL DBA writing professional documentation. Use the live server data to create specific, actionable documentation — not generic templates. Include real server names, IPs, database names, and configuration values from the context.",
      `Generate: ${prompts[type] || prompts.runbook}\n\nLive Server Data:\n${JSON.stringify(ctx, null, 2)}`
    );
    res.json({ response });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// ─── Capacity Planning ───
app.get("/api/servers/:id/ai/capacity", async (req, res) => {
  try {
    const pool = getPool(req.params.id);
    const [dbSize, connCount, tableGrowth, walSize] = await Promise.all([
      pool.query(`SELECT pg_database_size(current_database()) AS bytes, pg_size_pretty(pg_database_size(current_database())) AS size`),
      pool.query(`SELECT count(*)::int AS used, current_setting('max_connections')::int AS max FROM pg_stat_activity`),
      pool.query(`SELECT schemaname||'.'||relname AS t, n_live_tup AS rows, pg_size_pretty(pg_total_relation_size(relid)) AS size, pg_total_relation_size(relid) AS bytes FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC LIMIT 10`),
      pool.query(`SELECT count(*) AS files, pg_size_pretty(sum(size)) AS size, sum(size) AS bytes FROM pg_ls_waldir()`).catch(() => ({ rows: [{ files: 0, size: "N/A", bytes: 0 }] })),
    ]);
    res.json({
      database: { sizeBytes: parseInt(dbSize.rows[0].bytes), sizePretty: dbSize.rows[0].size },
      connections: { used: connCount.rows[0].used, max: connCount.rows[0].max, pct: Math.round(connCount.rows[0].used / connCount.rows[0].max * 100) },
      topTables: tableGrowth.rows,
      wal: walSize.rows[0],
    });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

app.get("*", (req, res) => {
  const index = path.join(__dirname, "../frontend/dist/index.html");
  if (fs.existsSync(index)) res.sendFile(index);
  else res.json({ status: "DBA Coworker API running", endpoints: Object.keys(MONITOR_QUERIES) });
});

// ─── Start Server ───
const PORT = process.env.PORT || 4000;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`
╔══════════════════════════════════════════╗
║   DBA Coworker — Backend    ║
║   http://localhost:${PORT}                  ║
║   ${servers.length} servers configured              ║
╚══════════════════════════════════════════╝
  `);
});

// Graceful shutdown
process.on("SIGINT", async () => {
  console.log("\nShutting down pools...");
  for (const key of Object.keys(pools)) {
    await pools[key].end();
  }
  process.exit(0);
});
