import { authUsers } from "drizzle-orm/supabase"

/** Supabase's auth.users table: not pulled, defined by drizzle-orm. */
export const usersInAuth = authUsers
const users = authUsers

import { pgTable, index, foreignKey, unique, check, uuid, text, smallint, jsonb, timestamp, boolean, uniqueIndex, integer, pgPolicy, bigint, numeric, date, primaryKey, real, pgEnum, halfvec } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"

export const appRole = pgEnum("app_role", ['candidate', 'recruiter', 'admin'])


export const emails = pgTable("emails", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: uuid("user_id"),
	kind: text().notNull(),
	dedupeKey: text("dedupe_key").notNull(),
	priority: smallint().default(0).notNull(),
	data: jsonb().default({}).notNull(),
	status: text().default('queued').notNull(),
	reason: text(),
	attempts: smallint().default(0).notNull(),
	sendAfter: timestamp("send_after", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	claimedAt: timestamp("claimed_at", { withTimezone: true, mode: 'string' }),
	sentAt: timestamp("sent_at", { withTimezone: true, mode: 'string' }),
	providerId: text("provider_id"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("emails_created").using("btree", table.createdAt.desc().nullsFirst().op("timestamptz_ops")),
	index("emails_queue").using("btree", table.priority.asc().nullsLast().op("timestamptz_ops"), table.createdAt.asc().nullsLast().op("timestamptz_ops")).where(sql`(status = 'queued'::text)`),
	index("emails_sent").using("btree", table.sentAt.asc().nullsLast().op("timestamptz_ops")).where(sql`(status = 'sent'::text)`),
	index("emails_user").using("btree", table.userId.asc().nullsLast().op("timestamptz_ops"), table.createdAt.desc().nullsFirst().op("timestamptz_ops")),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "emails_user_id_fkey"
		}).onDelete("cascade"),
	unique("emails_dedupe_key_key").on(table.dedupeKey),
	check("emails_data_check", sql`jsonb_typeof(data) = 'object'::text`),
	check("emails_dedupe_key_check", sql`(char_length(dedupe_key) >= 1) AND (char_length(dedupe_key) <= 200)`),
	check("emails_kind_check", sql`kind = ANY (ARRAY['application_status'::text, 'job_invite'::text, 'interview_reviewed'::text, 'company_approved'::text, 'company_rejected'::text, 'colleague_invite'::text, 'applicant_digest'::text, 'review_digest'::text, 'job_alert'::text, 'newsletter'::text, 'test'::text])`),
	check("emails_priority_check", sql`(priority >= 0) AND (priority <= 9)`),
	check("emails_provider_id_check", sql`char_length(provider_id) <= 100`),
	check("emails_reason_check", sql`reason ~ '^[a-z0-9_]{1,80}$'::text`),
	check("emails_status_check", sql`status = ANY (ARRAY['queued'::text, 'sending'::text, 'sent'::text, 'skipped'::text, 'failed'::text])`),
]);

export const programmes = pgTable("programmes", {
	id: text().primaryKey().notNull(),
	name: text().notNull(),
	country: text().notNull(),
	isActive: boolean("is_active").default(true).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	check("programmes_country_check", sql`country ~ '^[A-Z]{2}$'::text`),
	check("programmes_id_check", sql`id ~ '^[a-z0-9-]{2,40}$'::text`),
	check("programmes_name_check", sql`(char_length(name) >= 2) AND (char_length(name) <= 80)`),
]);

export const customerSources = pgTable("customer_sources", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	kind: text().notNull(),
	name: text().notNull(),
	slug: text(),
	isActive: boolean("is_active").default(true).notNull(),
	createdBy: uuid("created_by"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	uniqueIndex("customer_sources_name").using("btree", sql`lower(TRIM(BOTH FROM name))`),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "customer_sources_created_by_fkey"
		}).onDelete("set null"),
	unique("customer_sources_slug_key").on(table.slug),
	check("customer_sources_kind_check", sql`kind = ANY (ARRAY['partner'::text, 'channel'::text])`),
	check("customer_sources_name_check", sql`(char_length(TRIM(BOTH FROM name)) >= 2) AND (char_length(TRIM(BOTH FROM name)) <= 80)`),
	check("customer_sources_slug", sql`(kind = 'channel'::text) = (slug IS NOT NULL)`),
	check("customer_sources_slug_check", sql`slug ~ '^[a-z0-9][a-z0-9-]{1,39}$'::text`),
]);

export const accountSources = pgTable("account_sources", {
	userId: uuid("user_id").primaryKey().notNull(),
	sourceId: uuid("source_id").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("account_sources_source").using("btree", table.sourceId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.sourceId],
			foreignColumns: [customerSources.id],
			name: "account_sources_source_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "account_sources_user_id_fkey"
		}).onDelete("cascade"),
]);

export const customerLists = pgTable("customer_lists", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	sourceId: uuid("source_id").notNull(),
	programmeId: text("programme_id").notNull(),
	kind: text().notNull(),
	name: text().notNull(),
	sheetId: text("sheet_id"),
	sheetTab: text("sheet_tab"),
	columns: jsonb().notNull(),
	isActive: boolean("is_active").default(true).notNull(),
	lastReadAt: timestamp("last_read_at", { withTimezone: true, mode: 'string' }),
	lastStatus: text("last_status"),
	lastError: text("last_error"),
	createdBy: uuid("created_by"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	uniqueIndex("customer_lists_one_sheet").using("btree", table.sheetId.asc().nullsLast().op("text_ops"), table.sheetTab.asc().nullsLast().op("text_ops")).where(sql`(kind = 'google_sheet'::text)`),
	uniqueIndex("customer_lists_one_upload").using("btree", table.sourceId.asc().nullsLast().op("text_ops"), table.programmeId.asc().nullsLast().op("uuid_ops")).where(sql`(kind = 'upload'::text)`),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "customer_lists_created_by_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.programmeId],
			foreignColumns: [programmes.id],
			name: "customer_lists_programme_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.sourceId],
			foreignColumns: [customerSources.id],
			name: "customer_lists_source_id_fkey"
		}).onDelete("restrict"),
	check("customer_lists_columns_check", sql`(jsonb_typeof(columns) = 'object'::text) AND (columns ? 'email'::text)`),
	check("customer_lists_kind_check", sql`kind = ANY (ARRAY['google_sheet'::text, 'upload'::text])`),
	check("customer_lists_last_error_check", sql`char_length(last_error) <= 200`),
	check("customer_lists_last_status_check", sql`last_status = ANY (ARRAY['ok'::text, 'failed'::text])`),
	check("customer_lists_name_check", sql`(char_length(TRIM(BOTH FROM name)) >= 2) AND (char_length(TRIM(BOTH FROM name)) <= 120)`),
	check("customer_lists_sheet", sql`(kind = 'google_sheet'::text) = ((sheet_id IS NOT NULL) AND (sheet_tab IS NOT NULL))`),
	check("customer_lists_sheet_id_check", sql`sheet_id ~ '^[A-Za-z0-9_-]{20,100}$'::text`),
	check("customer_lists_sheet_tab_check", sql`(char_length(sheet_tab) >= 1) AND (char_length(sheet_tab) <= 100)`),
]);

export const enrolments = pgTable("enrolments", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	programmeId: text("programme_id").notNull(),
	sourceId: uuid("source_id").notNull(),
	listId: uuid("list_id"),
	userId: uuid("user_id"),
	status: text().default('open').notNull(),
	name: text(),
	email: text(),
	phone: text(),
	paymentRef: text("payment_ref"),
	paidAt: timestamp("paid_at", { withTimezone: true, mode: 'string' }),
	note: text(),
	linkVersion: integer("link_version").default(1).notNull(),
	linkSharedAt: timestamp("link_shared_at", { withTimezone: true, mode: 'string' }),
	joinedAt: timestamp("joined_at", { withTimezone: true, mode: 'string' }),
	cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: 'string' }),
	createdBy: uuid("created_by"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	uniqueIndex("enrolments_email").using("btree", table.programmeId.asc().nullsLast().op("text_ops"), table.email.asc().nullsLast().op("text_ops")).where(sql`(status <> 'cancelled'::text)`),
	index("enrolments_newest").using("btree", table.programmeId.asc().nullsLast().op("text_ops"), table.createdAt.desc().nullsFirst().op("timestamptz_ops")),
	uniqueIndex("enrolments_payment").using("btree", table.programmeId.asc().nullsLast().op("text_ops"), table.paymentRef.asc().nullsLast().op("text_ops")).where(sql`(payment_ref IS NOT NULL)`),
	index("enrolments_source").using("btree", table.sourceId.asc().nullsLast().op("uuid_ops")),
	uniqueIndex("enrolments_user").using("btree", table.programmeId.asc().nullsLast().op("uuid_ops"), table.userId.asc().nullsLast().op("uuid_ops")).where(sql`(status = 'joined'::text)`),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "enrolments_created_by_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.listId],
			foreignColumns: [customerLists.id],
			name: "enrolments_list_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.programmeId],
			foreignColumns: [programmes.id],
			name: "enrolments_programme_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.sourceId],
			foreignColumns: [customerSources.id],
			name: "enrolments_source_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "enrolments_user_id_fkey"
		}).onDelete("set null"),
	check("enrolments_contact", sql`(email IS NOT NULL) OR (status = 'cancelled'::text)`),
	check("enrolments_email_check", sql`(email = lower(email)) AND ((char_length(email) >= 3) AND (char_length(email) <= 320))`),
	check("enrolments_joined", sql`(status <> 'joined'::text) OR (joined_at IS NOT NULL)`),
	check("enrolments_link_version_check", sql`link_version >= 1`),
	check("enrolments_name_check", sql`char_length(name) <= 200`),
	check("enrolments_note_check", sql`char_length(note) <= 500`),
	check("enrolments_payment_ref_check", sql`(char_length(payment_ref) >= 1) AND (char_length(payment_ref) <= 100)`),
	check("enrolments_phone_check", sql`phone ~ '^\+[0-9]{8,15}$'::text`),
	check("enrolments_status_check", sql`status = ANY (ARRAY['open'::text, 'joined'::text, 'cancelled'::text])`),
]);

export const lynxChats = pgTable("lynx_chats", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: uuid("user_id").notNull(),
	area: text().notNull(),
	title: text().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	lastMessageAt: timestamp("last_message_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("lynx_chats_user").using("btree", table.userId.asc().nullsLast().op("text_ops"), table.area.asc().nullsLast().op("text_ops"), table.lastMessageAt.desc().nullsFirst().op("text_ops")),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "lynx_chats_user_id_fkey"
		}).onDelete("cascade"),
	unique("lynx_chats_id_user_id_key").on(table.id, table.userId),
	pgPolicy("lynx_chats: read own", { as: "permissive", for: "select", to: ["authenticated"], using: sql`(user_id = ( SELECT auth.uid() AS uid))` }),
	check("lynx_chats_area_check", sql`area = ANY (ARRAY['candidate'::text, 'recruiter'::text])`),
	check("lynx_chats_title_check", sql`(char_length(title) >= 1) AND (char_length(title) <= 80)`),
]);

export const lynxMessages = pgTable("lynx_messages", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	chatId: uuid("chat_id").notNull(),
	userId: uuid("user_id").notNull(),
	role: text().notNull(),
	content: text().notNull(),
	cards: jsonb().default([]).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("lynx_messages_chat").using("btree", table.chatId.asc().nullsLast().op("timestamptz_ops"), table.createdAt.asc().nullsLast().op("timestamptz_ops")),
	index("lynx_messages_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.chatId, table.userId],
			foreignColumns: [lynxChats.id, lynxChats.userId],
			name: "lynx_messages_chat_id_user_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("lynx_messages: read own", { as: "permissive", for: "select", to: ["authenticated"], using: sql`(user_id = ( SELECT auth.uid() AS uid))` }),
	check("lynx_messages_cards_check", sql`jsonb_typeof(cards) = 'array'::text`),
	check("lynx_messages_content_check", sql`char_length(content) <= 12000`),
	check("lynx_messages_role_check", sql`role = ANY (ARRAY['user'::text, 'assistant'::text])`),
]);

export const profiles = pgTable("profiles", {
	id: uuid().primaryKey().notNull(),
	role: appRole().default('candidate').notNull(),
	fullName: text("full_name"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.id],
			foreignColumns: [users.id],
			name: "profiles_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("profiles: read own", { as: "permissive", for: "select", to: ["authenticated"], using: sql`(( SELECT auth.uid() AS uid) = id)` }),
	pgPolicy("profiles: update own", { as: "permissive", for: "update", to: ["authenticated"] }),
	check("profiles_full_name_check", sql`char_length(full_name) <= 200`),
]);

export const aiCalls = pgTable("ai_calls", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "ai_calls_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	userId: uuid("user_id"),
	task: text().notNull(),
	model: text(),
	status: text().notNull(),
	inputTokens: integer("input_tokens"),
	outputTokens: integer("output_tokens"),
	latencyMs: integer("latency_ms"),
	costUsd: numeric("cost_usd", { precision: 12, scale:  6 }),
	errorCode: text("error_code"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("ai_calls_time").using("btree", table.createdAt.desc().nullsFirst().op("timestamptz_ops")),
	index("ai_calls_user_task_time").using("btree", table.userId.asc().nullsLast().op("timestamptz_ops"), table.task.asc().nullsLast().op("timestamptz_ops"), table.createdAt.desc().nullsFirst().op("text_ops")),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "ai_calls_user_id_fkey"
		}).onDelete("set null"),
	check("ai_calls_error_code_check", sql`char_length(error_code) <= 64`),
	check("ai_calls_model_check", sql`char_length(model) <= 128`),
	check("ai_calls_status_check", sql`status = ANY (ARRAY['ok'::text, 'error'::text, 'capped'::text])`),
	check("ai_calls_task_check", sql`char_length(task) <= 64`),
]);

export const freeEmailDomains = pgTable("free_email_domains", {
	domain: text().primaryKey().notNull(),
}, (table) => [
	check("free_email_domains_domain_check", sql`domain = lower(domain)`),
]);

export const cvs = pgTable("cvs", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: uuid("user_id").default(sql`auth.uid()`).notNull(),
	storagePath: text("storage_path").notNull(),
	fileName: text("file_name").notNull(),
	mediaType: text("media_type").notNull(),
	sizeBytes: integer("size_bytes"),
	status: text().default('uploaded').notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("cvs_user_time").using("btree", table.userId.asc().nullsLast().op("timestamptz_ops"), table.createdAt.desc().nullsFirst().op("timestamptz_ops")),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "cvs_user_id_fkey"
		}).onDelete("cascade"),
	unique("cvs_storage_path_key").on(table.storagePath),
	pgPolicy("cvs: candidates add own", { as: "permissive", for: "insert", to: ["authenticated"], withCheck: sql`((user_id = ( SELECT auth.uid() AS uid)) AND (( SELECT my_role() AS my_role) = 'candidate'::app_role))`  }),
	pgPolicy("cvs: candidates delete own", { as: "permissive", for: "delete", to: ["authenticated"] }),
	pgPolicy("cvs: candidates read own", { as: "permissive", for: "select", to: ["authenticated"] }),
	pgPolicy("cvs: candidates update own", { as: "permissive", for: "update", to: ["authenticated"] }),
	check("cvs_file_name_check", sql`(char_length(file_name) >= 1) AND (char_length(file_name) <= 255)`),
	check("cvs_media_type_check", sql`media_type = ANY (ARRAY['application/pdf'::text, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'::text])`),
	check("cvs_path_in_own_folder", sql`storage_path ~~ ((user_id)::text || '/%'::text)`),
	check("cvs_size_bytes_check", sql`(size_bytes >= 1) AND (size_bytes <= 10485760)`),
	check("cvs_status_check", sql`status = ANY (ARRAY['uploaded'::text, 'parsing'::text, 'parsed'::text, 'failed'::text, 'not_a_cv'::text])`),
	check("cvs_storage_path_check", sql`char_length(storage_path) <= 255`),
]);

export const cvVersions = pgTable("cv_versions", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	cvId: uuid("cv_id").notNull(),
	userId: uuid("user_id").default(sql`auth.uid()`).notNull(),
	version: integer().notNull(),
	source: text().notNull(),
	label: text(),
	data: jsonb().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("cv_versions_cv").using("btree", table.cvId.asc().nullsLast().op("int4_ops"), table.version.desc().nullsFirst().op("uuid_ops")),
	index("cv_versions_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.cvId],
			foreignColumns: [cvs.id],
			name: "cv_versions_cv_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "cv_versions_user_id_fkey"
		}).onDelete("cascade"),
	unique("cv_versions_cv_id_version_key").on(table.cvId, table.version),
	pgPolicy("cv_versions: candidates add own", { as: "permissive", for: "insert", to: ["authenticated"], withCheck: sql`(user_id = ( SELECT auth.uid() AS uid))`  }),
	pgPolicy("cv_versions: candidates delete own", { as: "permissive", for: "delete", to: ["authenticated"] }),
	pgPolicy("cv_versions: candidates read own", { as: "permissive", for: "select", to: ["authenticated"] }),
	check("cv_versions_data_check", sql`(jsonb_typeof(data) = 'object'::text) AND (pg_column_size(data) <= 262144)`),
	check("cv_versions_label_check", sql`char_length(label) <= 120`),
	check("cv_versions_source_check", sql`source = ANY (ARRAY['parsed'::text, 'ai_edit'::text, 'candidate_edit'::text, 'tailored'::text])`),
	check("cv_versions_version_check", sql`version >= 1`),
]);

export const lynxFacts = pgTable("lynx_facts", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: uuid("user_id").default(sql`auth.uid()`).notNull(),
	category: text().notNull(),
	text: text().notNull(),
	source: text().notNull(),
	cvVersionId: uuid("cv_version_id"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("lynx_facts_cv_version").using("btree", table.cvVersionId.asc().nullsLast().op("uuid_ops")),
	index("lynx_facts_user").using("btree", table.userId.asc().nullsLast().op("timestamptz_ops"), table.category.asc().nullsLast().op("timestamptz_ops"), table.createdAt.asc().nullsLast().op("text_ops")),
	foreignKey({
			columns: [table.cvVersionId],
			foreignColumns: [cvVersions.id],
			name: "lynx_facts_cv_version_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "lynx_facts_user_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("lynx_facts: add own", { as: "permissive", for: "insert", to: ["authenticated"], withCheck: sql`((user_id = ( SELECT auth.uid() AS uid)) AND (( SELECT my_role() AS my_role) = 'candidate'::app_role))`  }),
	pgPolicy("lynx_facts: delete own", { as: "permissive", for: "delete", to: ["authenticated"] }),
	pgPolicy("lynx_facts: edit own", { as: "permissive", for: "update", to: ["authenticated"] }),
	pgPolicy("lynx_facts: read own", { as: "permissive", for: "select", to: ["authenticated"] }),
	check("lynx_facts_category_check", sql`category = ANY (ARRAY['summary'::text, 'experience'::text, 'education'::text, 'skill'::text, 'project'::text, 'certification'::text, 'language'::text, 'achievement'::text, 'preference'::text, 'goal'::text, 'personal'::text, 'other'::text])`),
	check("lynx_facts_cv_source", sql`(source = 'cv'::text) = (cv_version_id IS NOT NULL)`),
	check("lynx_facts_source_check", sql`source = ANY (ARRAY['cv'::text, 'interview'::text, 'chat'::text, 'candidate'::text])`),
	check("lynx_facts_text_check", sql`(char_length(text) >= 1) AND (char_length(text) <= 300)`),
]);

export const candidates = pgTable("candidates", {
	userId: uuid("user_id").default(sql`auth.uid()`).primaryKey().notNull(),
	targetRoles: text("target_roles").array().default([""]).notNull(),
	countries: text().array().default([""]).notNull(),
	experienceLevel: text("experience_level"),
	educationLevel: text("education_level"),
	pathways: text().array().default([""]).notNull(),
	visaStatus: text("visa_status"),
	currentLocation: text("current_location"),
	phone: text(),
	phoneIsWhatsapp: boolean("phone_is_whatsapp").default(false).notNull(),
	visibleToRecruiters: boolean("visible_to_recruiters").default(false).notNull(),
	showContactToRecruiters: boolean("show_contact_to_recruiters").default(false).notNull(),
	jobAlerts: boolean("job_alerts").default(false).notNull(),
	newsletter: boolean().default(false).notNull(),
	matchingCvVersionId: uuid("matching_cv_version_id"),
	onboardedAt: timestamp("onboarded_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.matchingCvVersionId],
			foreignColumns: [cvVersions.id],
			name: "candidates_matching_cv_version_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "candidates_user_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("candidates: add own", { as: "permissive", for: "insert", to: ["authenticated"], withCheck: sql`((user_id = ( SELECT auth.uid() AS uid)) AND (( SELECT my_role() AS my_role) = 'candidate'::app_role))`  }),
	pgPolicy("candidates: read own", { as: "permissive", for: "select", to: ["authenticated"] }),
	pgPolicy("candidates: update own", { as: "permissive", for: "update", to: ["authenticated"] }),
	check("candidates_countries_check", sql`(cardinality(countries) <= 10) AND (countries <@ ARRAY['AE'::text, 'SA'::text, 'QA'::text, 'OM'::text, 'KW'::text, 'BH'::text, 'DE'::text, 'NL'::text, 'IE'::text, 'GB'::text, 'FR'::text, 'BE'::text, 'LU'::text, 'AT'::text, 'CH'::text, 'PL'::text, 'CZ'::text, 'SE'::text, 'FI'::text, 'DK'::text, 'NO'::text, 'IT'::text, 'ES'::text, 'PT'::text, 'EE'::text, 'MT'::text, 'CY'::text, 'SG'::text, 'MY'::text, 'JP'::text, 'AU'::text, 'NZ'::text, 'CA'::text, 'US'::text, 'IN'::text])`),
	check("candidates_current_location_check", sql`char_length(current_location) <= 120`),
	check("candidates_education_level_check", sql`education_level = ANY (ARRAY['high_school'::text, 'diploma'::text, 'bachelors'::text, 'masters'::text, 'doctorate'::text, 'other'::text])`),
	check("candidates_experience_level_check", sql`experience_level = ANY (ARRAY['student'::text, 'fresher'::text, 'junior'::text, 'mid'::text, 'senior'::text, 'lead'::text])`),
	check("candidates_pathways_check", sql`pathways <@ ARRAY['internship'::text, 'first_job'::text, 'job_switch'::text, 'higher_education'::text]`),
	check("candidates_phone_check", sql`char_length(phone) <= 20`),
	check("candidates_target_roles_check", sql`cardinality(target_roles) <= 5`),
	check("candidates_visa_status_check", sql`visa_status = ANY (ARRAY['needs_sponsorship'::text, 'has_permit'::text, 'citizen'::text, 'not_sure'::text])`),
]);

export const consents = pgTable("consents", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "consents_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	userId: uuid("user_id").default(sql`auth.uid()`).notNull(),
	kind: text().notNull(),
	granted: boolean().notNull(),
	textVersion: text("text_version").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("consents_user_kind_time").using("btree", table.userId.asc().nullsLast().op("text_ops"), table.kind.asc().nullsLast().op("text_ops"), table.createdAt.desc().nullsFirst().op("text_ops")),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "consents_user_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("consents: add own", { as: "permissive", for: "insert", to: ["authenticated"], withCheck: sql`(user_id = ( SELECT auth.uid() AS uid))`  }),
	pgPolicy("consents: read own", { as: "permissive", for: "select", to: ["authenticated"] }),
	check("consents_kind_check", sql`kind = ANY (ARRAY['recruiter_visibility'::text, 'recruiter_contact'::text, 'job_alerts'::text, 'newsletter'::text, 'interview'::text, 'interview_recording'::text, 'interview_proctoring'::text, 'interview_share_results'::text, 'interview_share_recording'::text, 'application_updates'::text, 'job_invites'::text, 'applicant_digest'::text, 'review_digest'::text, 'programme_processing'::text, 'offers_contact'::text])`),
	check("consents_text_version_check", sql`char_length(text_version) <= 32`),
]);

export const atsCompanies = pgTable("ats_companies", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	ats: text().notNull(),
	slug: text().notNull(),
	name: text().notNull(),
	enabled: boolean().default(true).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	unique("ats_companies_ats_slug_key").on(table.ats, table.slug),
	check("ats_companies_ats_check", sql`ats = ANY (ARRAY['greenhouse'::text, 'lever'::text, 'ashby'::text, 'smartrecruiters'::text, 'recruitee'::text])`),
	check("ats_companies_name_check", sql`(char_length(name) >= 1) AND (char_length(name) <= 120)`),
	check("ats_companies_slug_check", sql`slug ~ '^[A-Za-z0-9_.-]{1,80}$'::text`),
]);

export const jobSources = pgTable("job_sources", {
	id: text().primaryKey().notNull(),
	name: text().notNull(),
	kind: text().notNull(),
	enabled: boolean().default(false).notNull(),
	config: jsonb().default({}).notNull(),
	notes: text(),
	runRequestedAt: timestamp("run_requested_at", { withTimezone: true, mode: 'string' }),
	lastRunAt: timestamp("last_run_at", { withTimezone: true, mode: 'string' }),
	lastStatus: text("last_status"),
	lastError: text("last_error"),
	activeJobs: integer("active_jobs").default(0).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	pgPolicy("job_sources: signed-in users read names", { as: "permissive", for: "select", to: ["authenticated"], using: sql`true` }),
	check("job_sources_config_check", sql`jsonb_typeof(config) = 'object'::text`),
	check("job_sources_hyperlynx_not_fetched", sql`(kind <> 'hyperlynx'::text) OR ((NOT enabled) AND (run_requested_at IS NULL))`),
	check("job_sources_id_check", sql`id ~ '^[a-z0-9_]{2,40}$'::text`),
	check("job_sources_kind_check", sql`kind = ANY (ARRAY['curated'::text, 'api'::text, 'ats'::text, 'scraper'::text, 'hyperlynx'::text])`),
	check("job_sources_last_error_check", sql`char_length(last_error) <= 500`),
	check("job_sources_last_status_check", sql`last_status = ANY (ARRAY['ok'::text, 'failed'::text, 'partial'::text])`),
	check("job_sources_name_check", sql`char_length(name) <= 80`),
	check("job_sources_notes_check", sql`char_length(notes) <= 500`),
]);

export const jobRuns = pgTable("job_runs", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "job_runs_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	sourceId: text("source_id").notNull(),
	startedAt: timestamp("started_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	finishedAt: timestamp("finished_at", { withTimezone: true, mode: 'string' }),
	status: text().default('running').notNull(),
	fetched: integer().default(0).notNull(),
	kept: integer().default(0).notNull(),
	inserted: integer().default(0).notNull(),
	updated: integer().default(0).notNull(),
	expired: integer().default(0).notNull(),
	error: text(),
}, (table) => [
	index("job_runs_source_time").using("btree", table.sourceId.asc().nullsLast().op("text_ops"), table.startedAt.desc().nullsFirst().op("text_ops")),
	foreignKey({
			columns: [table.sourceId],
			foreignColumns: [jobSources.id],
			name: "job_runs_source_id_fkey"
		}).onDelete("cascade"),
	check("job_runs_error_check", sql`char_length(error) <= 500`),
	check("job_runs_status_check", sql`status = ANY (ARRAY['running'::text, 'ok'::text, 'failed'::text, 'partial'::text])`),
]);

export const jobs = pgTable("jobs", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	sourceId: text("source_id").notNull(),
	externalId: text("external_id").notNull(),
	url: text().notNull(),
	title: text().notNull(),
	company: text(),
	location: text(),
	country: text(),
	city: text(),
	remote: boolean().default(false).notNull(),
	employmentType: text("employment_type"),
	seniority: text(),
	field: text(),
	description: text(),
	salaryText: text("salary_text"),
	salaryMin: numeric("salary_min"),
	salaryMax: numeric("salary_max"),
	salaryCurrency: text("salary_currency"),
	postedAt: timestamp("posted_at", { withTimezone: true, mode: 'string' }),
	deadline: date(),
	firstSeenAt: timestamp("first_seen_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	lastSeenAt: timestamp("last_seen_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	status: text().default('active').notNull(),
	expiredAt: timestamp("expired_at", { withTimezone: true, mode: 'string' }),
	isAffiliated: boolean("is_affiliated").default(false).notNull(),
	dedupeKey: text("dedupe_key").notNull(),
	duplicateOf: uuid("duplicate_of"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	embedding: halfvec("embedding", { dimensions: 768 }),
	embeddingModel: text("embedding_model"),
}, (table) => [
	index("jobs_country").using("btree", table.country.asc().nullsLast().op("text_ops")).where(sql`(status = 'active'::text)`),
	index("jobs_dedupe").using("btree", table.dedupeKey.asc().nullsLast().op("text_ops")).where(sql`(duplicate_of IS NULL)`),
	index("jobs_duplicate_of").using("btree", table.duplicateOf.asc().nullsLast().op("uuid_ops")).where(sql`(duplicate_of IS NOT NULL)`),
	index("jobs_feed").using("btree", table.postedAt.desc().nullsLast().op("timestamptz_ops")).where(sql`((status = 'active'::text) AND (duplicate_of IS NULL))`),
	index("jobs_source_status").using("btree", table.sourceId.asc().nullsLast().op("text_ops"), table.status.asc().nullsLast().op("text_ops")),
	foreignKey({
			columns: [table.duplicateOf],
			foreignColumns: [table.id],
			name: "jobs_duplicate_of_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.sourceId],
			foreignColumns: [jobSources.id],
			name: "jobs_source_id_fkey"
		}).onDelete("cascade"),
	unique("jobs_source_id_external_id_key").on(table.sourceId, table.externalId),
	pgPolicy("jobs: signed-in users read active jobs", { as: "permissive", for: "select", to: ["authenticated"], using: sql`((status = 'active'::text) AND (duplicate_of IS NULL))` }),
	check("jobs_city_check", sql`char_length(city) <= 120`),
	check("jobs_company_check", sql`char_length(company) <= 200`),
	check("jobs_country_check", sql`country ~ '^[A-Z]{2}$'::text`),
	check("jobs_dedupe_key_check", sql`char_length(dedupe_key) <= 64`),
	check("jobs_description_check", sql`char_length(description) <= 20000`),
	check("jobs_embedding_model_check", sql`char_length(embedding_model) <= 100`),
	check("jobs_employment_type_check", sql`employment_type = ANY (ARRAY['full_time'::text, 'part_time'::text, 'contract'::text, 'internship'::text, 'scholarship'::text, 'fellowship'::text, 'temporary'::text])`),
	check("jobs_external_id_check", sql`char_length(external_id) <= 300`),
	check("jobs_field_check", sql`field = ANY (ARRAY['cybersecurity'::text, 'software'::text, 'data_ai'::text, 'cloud_devops'::text, 'product_project'::text, 'marketing'::text, 'sales'::text, 'finance'::text, 'hr'::text, 'operations'::text, 'design'::text, 'core_engineering'::text, 'healthcare'::text, 'customer_support'::text, 'hospitality'::text, 'education'::text, 'other'::text])`),
	check("jobs_location_check", sql`char_length(location) <= 300`),
	check("jobs_salary_currency_check", sql`salary_currency ~ '^[A-Z]{3}$'::text`),
	check("jobs_salary_text_check", sql`char_length(salary_text) <= 200`),
	check("jobs_seniority_check", sql`seniority = ANY (ARRAY['entry'::text, 'mid'::text, 'senior'::text])`),
	check("jobs_status_check", sql`status = ANY (ARRAY['active'::text, 'expired'::text])`),
	check("jobs_title_check", sql`(char_length(title) >= 1) AND (char_length(title) <= 300)`),
	check("jobs_url_check", sql`char_length(url) <= 2000`),
]);

export const candidateMatchState = pgTable("candidate_match_state", {
	userId: uuid("user_id").primaryKey().notNull(),
	profileHash: text("profile_hash"),
	embedding: halfvec("embedding", { dimensions: 768 }),
	requestedAt: timestamp("requested_at", { withTimezone: true, mode: 'string' }),
	matchedAt: timestamp("matched_at", { withTimezone: true, mode: 'string' }),
	matches: integer().default(0).notNull(),
	lastError: text("last_error"),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "candidate_match_state_user_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("candidate_match_state: candidates read their own", { as: "permissive", for: "select", to: ["authenticated"], using: sql`(user_id = ( SELECT auth.uid() AS uid))` }),
	check("candidate_match_state_last_error_check", sql`char_length(last_error) <= 300`),
]);

export const deliverables = pgTable("deliverables", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	enrolmentId: uuid("enrolment_id").notNull(),
	kind: text().notNull(),
	target: smallint().default(0).notNull(),
	failures: smallint().default(0).notNull(),
	failedAt: timestamp("failed_at", { withTimezone: true, mode: 'string' }),
	againAt: timestamp("again_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.enrolmentId],
			foreignColumns: [intakes.enrolmentId],
			name: "deliverables_enrolment_id_fkey"
		}).onDelete("cascade"),
	unique("deliverables_one_each").on(table.enrolmentId, table.kind, table.target),
	check("deliverables_failures_check", sql`failures >= 0`),
	check("deliverables_kind_check", sql`kind = ANY (ARRAY['cv'::text, 'linkedin'::text, 'roadmap'::text])`),
	check("deliverables_target", sql`CHECK (
CASE
    WHEN (kind = 'cv'::text) THEN ((target >= 1) AND (target <= 3))
    ELSE (target = 0)
END)`),
]);

export const deliverableVersions = pgTable("deliverable_versions", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	deliverableId: uuid("deliverable_id").notNull(),
	version: integer().notNull(),
	author: text().default('lynx').notNull(),
	data: jsonb().notNull(),
	checks: jsonb().default([]).notNull(),
	openChecks: integer("open_checks").default(0).notNull(),
	factsAt: timestamp("facts_at", { withTimezone: true, mode: 'string' }).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.deliverableId],
			foreignColumns: [deliverables.id],
			name: "deliverable_versions_deliverable_id_fkey"
		}).onDelete("cascade"),
	unique("deliverable_versions_number").on(table.deliverableId, table.version),
	check("deliverable_versions_author_check", sql`author = ANY (ARRAY['lynx'::text, 'team'::text])`),
	check("deliverable_versions_checks_check", sql`(jsonb_typeof(checks) = 'array'::text) AND (pg_column_size(checks) <= 1048576)`),
	check("deliverable_versions_data_check", sql`(jsonb_typeof(data) = 'object'::text) AND (pg_column_size(data) <= 524288)`),
	check("deliverable_versions_open_checks_check", sql`open_checks >= 0`),
	check("deliverable_versions_version_check", sql`version > 0`),
]);

export const companies = pgTable("companies", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	name: text().notNull(),
	website: text().notNull(),
	websiteDomain: text("website_domain").notNull(),
	emailDomain: text("email_domain").notNull(),
	domainMatches: boolean("domain_matches").notNull(),
	country: text(),
	about: text(),
	logoPath: text("logo_path"),
	status: text().default('pending').notNull(),
	isAffiliated: boolean("is_affiliated").default(false).notNull(),
	reviewNote: text("review_note"),
	reviewedAt: timestamp("reviewed_at", { withTimezone: true, mode: 'string' }),
	reviewedBy: uuid("reviewed_by"),
	createdBy: uuid("created_by"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("companies_status").using("btree", table.status.asc().nullsLast().op("text_ops"), table.createdAt.desc().nullsFirst().op("text_ops")),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "companies_created_by_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.reviewedBy],
			foreignColumns: [users.id],
			name: "companies_reviewed_by_fkey"
		}).onDelete("set null"),
	unique("companies_email_domain_key").on(table.emailDomain),
	pgPolicy("companies: members read their company", { as: "permissive", for: "select", to: ["authenticated"], using: sql`(id = ( SELECT my_company_id() AS my_company_id))` }),
	check("companies_about_check", sql`char_length(about) <= 1000`),
	check("companies_country_check", sql`country ~ '^[A-Z]{2}$'::text`),
	check("companies_email_domain_check", sql`email_domain ~ '^[a-z0-9.-]{1,253}$'::text`),
	check("companies_logo_path_check", sql`char_length(logo_path) <= 300`),
	check("companies_name_check", sql`(char_length(name) >= 1) AND (char_length(name) <= 120)`),
	check("companies_review_note_check", sql`char_length(review_note) <= 500`),
	check("companies_status_check", sql`status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])`),
	check("companies_website_check", sql`(char_length(website) >= 1) AND (char_length(website) <= 300)`),
	check("companies_website_domain_check", sql`website_domain ~ '^[a-z0-9.-]{1,253}$'::text`),
]);

export const companyMembers = pgTable("company_members", {
	userId: uuid("user_id").primaryKey().notNull(),
	companyId: uuid("company_id").notNull(),
	companyRole: text("company_role").default('member').notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("company_members_company").using("btree", table.companyId.asc().nullsLast().op("timestamptz_ops"), table.createdAt.asc().nullsLast().op("timestamptz_ops")),
	foreignKey({
			columns: [table.companyId],
			foreignColumns: [companies.id],
			name: "company_members_company_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "company_members_user_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("company_members: members read colleagues", { as: "permissive", for: "select", to: ["authenticated"], using: sql`(company_id = ( SELECT my_company_id() AS my_company_id))` }),
	check("company_members_company_role_check", sql`company_role = ANY (ARRAY['admin'::text, 'member'::text])`),
]);

export const companyInvites = pgTable("company_invites", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	companyId: uuid("company_id").notNull(),
	email: text().notNull(),
	tokenHash: text("token_hash").notNull(),
	invitedBy: uuid("invited_by"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'string' }).default(sql`(now() + '14 days'::interval)`).notNull(),
	acceptedAt: timestamp("accepted_at", { withTimezone: true, mode: 'string' }),
	acceptedBy: uuid("accepted_by"),
}, (table) => [
	uniqueIndex("company_invites_open").using("btree", table.companyId.asc().nullsLast().op("text_ops"), table.email.asc().nullsLast().op("text_ops")).where(sql`(accepted_at IS NULL)`),
	foreignKey({
			columns: [table.acceptedBy],
			foreignColumns: [users.id],
			name: "company_invites_accepted_by_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.companyId],
			foreignColumns: [companies.id],
			name: "company_invites_company_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.invitedBy],
			foreignColumns: [users.id],
			name: "company_invites_invited_by_fkey"
		}).onDelete("set null"),
	unique("company_invites_token_hash_key").on(table.tokenHash),
	pgPolicy("company_invites: company admins read invites", { as: "permissive", for: "select", to: ["authenticated"], using: sql`((company_id = ( SELECT my_company_id() AS my_company_id)) AND (( SELECT my_company_role() AS my_company_role) = 'admin'::text))` }),
	check("company_invites_email_check", sql`(email = lower(email)) AND ((char_length(email) >= 3) AND (char_length(email) <= 320))`),
	check("company_invites_token_hash_check", sql`token_hash ~ '^[0-9a-f]{64}$'::text`),
]);

export const jobPostings = pgTable("job_postings", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	companyId: uuid("company_id").notNull(),
	createdBy: uuid("created_by"),
	status: text().default('draft').notNull(),
	title: text().notNull(),
	employmentType: text("employment_type").notNull(),
	field: text().notNull(),
	seniority: text().notNull(),
	country: text(),
	city: text(),
	remote: boolean().default(false).notNull(),
	salaryMin: numeric("salary_min"),
	salaryMax: numeric("salary_max"),
	salaryCurrency: text("salary_currency"),
	salaryPeriod: text("salary_period"),
	description: text().default('').notNull(),
	deadline: date(),
	screeningQuestions: jsonb("screening_questions").default([]).notNull(),
	requireInterview: boolean("require_interview").default(false).notNull(),
	jobId: uuid("job_id"),
	publishedAt: timestamp("published_at", { withTimezone: true, mode: 'string' }),
	closedAt: timestamp("closed_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("job_postings_company").using("btree", table.companyId.asc().nullsLast().op("timestamptz_ops"), table.updatedAt.desc().nullsFirst().op("timestamptz_ops")),
	foreignKey({
			columns: [table.companyId],
			foreignColumns: [companies.id],
			name: "job_postings_company_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "job_postings_created_by_fkey"
		}).onDelete("set null"),
	unique("job_postings_job_id_key").on(table.jobId),
	pgPolicy("job_postings: members read their company's postings", { as: "permissive", for: "select", to: ["authenticated"], using: sql`(company_id = ( SELECT my_company_id() AS my_company_id))` }),
	check("job_postings_check", sql`remote OR (country IS NOT NULL)`),
	check("job_postings_check1", sql`(salary_min IS NULL) OR (salary_max IS NULL) OR (salary_max >= salary_min)`),
	check("job_postings_check2", sql`((salary_min IS NULL) AND (salary_max IS NULL)) OR ((salary_currency IS NOT NULL) AND (salary_period IS NOT NULL))`),
	check("job_postings_city_check", sql`char_length(city) <= 120`),
	check("job_postings_country_check", sql`country ~ '^[A-Z]{2}$'::text`),
	check("job_postings_description_check", sql`char_length(description) <= 20000`),
	check("job_postings_employment_type_check", sql`employment_type = ANY (ARRAY['full_time'::text, 'part_time'::text, 'contract'::text, 'internship'::text, 'temporary'::text])`),
	check("job_postings_field_check", sql`field = ANY (ARRAY['cybersecurity'::text, 'software'::text, 'data_ai'::text, 'cloud_devops'::text, 'product_project'::text, 'marketing'::text, 'sales'::text, 'finance'::text, 'hr'::text, 'operations'::text, 'design'::text, 'core_engineering'::text, 'healthcare'::text, 'customer_support'::text, 'hospitality'::text, 'education'::text, 'other'::text])`),
	check("job_postings_salary_currency_check", sql`salary_currency ~ '^[A-Z]{3}$'::text`),
	check("job_postings_salary_max_check", sql`(salary_max >= (0)::numeric) AND (salary_max < (1000000000)::numeric)`),
	check("job_postings_salary_min_check", sql`(salary_min >= (0)::numeric) AND (salary_min < (1000000000)::numeric)`),
	check("job_postings_salary_period_check", sql`salary_period = ANY (ARRAY['month'::text, 'year'::text])`),
	check("job_postings_screening_questions_check", sql`(jsonb_typeof(screening_questions) = 'array'::text) AND (jsonb_array_length(screening_questions) <= 3)`),
	check("job_postings_seniority_check", sql`seniority = ANY (ARRAY['entry'::text, 'mid'::text, 'senior'::text])`),
	check("job_postings_status_check", sql`status = ANY (ARRAY['draft'::text, 'published'::text, 'closed'::text])`),
	check("job_postings_title_check", sql`(char_length(title) >= 1) AND (char_length(title) <= 200)`),
]);

export const intakes = pgTable("intakes", {
	enrolmentId: uuid("enrolment_id").primaryKey().notNull(),
	userId: uuid("user_id").notNull(),
	status: text().default('draft').notNull(),
	answers: jsonb().notNull(),
	linkedinPath: text("linkedin_path"),
	linkedinName: text("linkedin_name"),
	linkedinData: jsonb("linkedin_data"),
	readFrom: text("read_from"),
	cvVersionId: uuid("cv_version_id"),
	cvData: jsonb("cv_data"),
	consentedAt: timestamp("consented_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	mayContact: boolean("may_contact").default(false).notNull(),
	submittedAt: timestamp("submitted_at", { withTimezone: true, mode: 'string' }),
	startedAt: timestamp("started_at", { withTimezone: true, mode: 'string' }),
	dueAt: timestamp("due_at", { withTimezone: true, mode: 'string' }),
	pausedAt: timestamp("paused_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("intakes_due").using("btree", table.dueAt.asc().nullsLast().op("timestamptz_ops")).where(sql`(status = 'submitted'::text)`),
	index("intakes_user").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.cvVersionId],
			foreignColumns: [cvVersions.id],
			name: "intakes_cv_version_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.enrolmentId],
			foreignColumns: [enrolments.id],
			name: "intakes_enrolment_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "intakes_user_id_fkey"
		}).onDelete("cascade"),
	check("intakes_answers_check", sql`(jsonb_typeof(answers) = 'object'::text) AND (pg_column_size(answers) <= 524288)`),
	check("intakes_check", sql`linkedin_path ~~ ((user_id)::text || '/%'::text)`),
	check("intakes_clock", sql`((started_at IS NULL) = (due_at IS NULL)) AND ((paused_at IS NULL) OR (started_at IS NOT NULL))`),
	check("intakes_cv_data_check", sql`jsonb_typeof(cv_data) = 'object'::text`),
	check("intakes_linkedin", sql`(linkedin_path IS NULL) = (linkedin_name IS NULL)`),
	check("intakes_linkedin_data_check", sql`jsonb_typeof(linkedin_data) = 'object'::text`),
	check("intakes_linkedin_name_check", sql`(char_length(linkedin_name) >= 1) AND (char_length(linkedin_name) <= 255)`),
	check("intakes_read_from_check", sql`char_length(read_from) <= 400`),
	check("intakes_sent", sql`(status = 'draft'::text) OR ((submitted_at IS NOT NULL) AND (cv_data IS NOT NULL) AND (linkedin_path IS NOT NULL) AND (started_at IS NOT NULL))`),
	check("intakes_status_check", sql`status = ANY (ARRAY['draft'::text, 'submitted'::text])`),
]);

export const intakeQuestions = pgTable("intake_questions", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	enrolmentId: uuid("enrolment_id").notNull(),
	question: text().notNull(),
	askedBy: uuid("asked_by"),
	askedAt: timestamp("asked_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	answer: text(),
	answeredAt: timestamp("answered_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	index("intake_questions_enrolment").using("btree", table.enrolmentId.asc().nullsLast().op("timestamptz_ops"), table.askedAt.asc().nullsLast().op("timestamptz_ops")),
	foreignKey({
			columns: [table.askedBy],
			foreignColumns: [users.id],
			name: "intake_questions_asked_by_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.enrolmentId],
			foreignColumns: [intakes.enrolmentId],
			name: "intake_questions_enrolment_id_fkey"
		}).onDelete("cascade"),
	check("intake_questions_answer_check", sql`(char_length(TRIM(BOTH FROM answer)) >= 1) AND (char_length(TRIM(BOTH FROM answer)) <= 3000)`),
	check("intake_questions_answered", sql`(answer IS NULL) = (answered_at IS NULL)`),
	check("intake_questions_question_check", sql`(char_length(TRIM(BOTH FROM question)) >= 3) AND (char_length(TRIM(BOTH FROM question)) <= 1000)`),
]);

export const candidateProfileViews = pgTable("candidate_profile_views", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "candidate_profile_views_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	recruiterId: uuid("recruiter_id").notNull(),
	companyId: uuid("company_id").notNull(),
	candidateId: uuid("candidate_id").notNull(),
	searchId: uuid("search_id"),
	counted: boolean().notNull(),
	applicant: boolean().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("candidate_profile_views_candidate").using("btree", table.candidateId.asc().nullsLast().op("timestamptz_ops"), table.createdAt.desc().nullsFirst().op("timestamptz_ops")),
	index("candidate_profile_views_recruiter").using("btree", table.recruiterId.asc().nullsLast().op("timestamptz_ops"), table.createdAt.desc().nullsFirst().op("timestamptz_ops")),
	foreignKey({
			columns: [table.candidateId],
			foreignColumns: [users.id],
			name: "candidate_profile_views_candidate_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.companyId],
			foreignColumns: [companies.id],
			name: "candidate_profile_views_company_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.recruiterId],
			foreignColumns: [users.id],
			name: "candidate_profile_views_recruiter_id_fkey"
		}).onDelete("cascade"),
]);

export const applicationEvents = pgTable("application_events", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "application_events_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	applicationId: uuid("application_id").notNull(),
	actorId: uuid("actor_id"),
	kind: text().notNull(),
	stage: text(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("application_events_application").using("btree", table.applicationId.asc().nullsLast().op("timestamptz_ops"), table.createdAt.asc().nullsLast().op("timestamptz_ops")),
	foreignKey({
			columns: [table.actorId],
			foreignColumns: [users.id],
			name: "application_events_actor_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.applicationId],
			foreignColumns: [applications.id],
			name: "application_events_application_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("application_events: readable with the application", { as: "permissive", for: "select", to: ["authenticated"], using: sql`(EXISTS ( SELECT 1
   FROM applications a
  WHERE (a.id = application_events.application_id)))` }),
	check("application_events_kind_check", sql`kind = ANY (ARRAY['applied'::text, 'stage'::text, 'withdrawn'::text])`),
	check("application_events_stage_check", sql`stage = ANY (ARRAY['new'::text, 'shortlisted'::text, 'rejected'::text, 'hired'::text])`),
]);

export const shortlists = pgTable("shortlists", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	companyId: uuid("company_id").notNull(),
	createdBy: uuid("created_by"),
	name: text().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("shortlists_company").using("btree", table.companyId.asc().nullsLast().op("timestamptz_ops"), table.updatedAt.desc().nullsFirst().op("timestamptz_ops")),
	foreignKey({
			columns: [table.companyId],
			foreignColumns: [companies.id],
			name: "shortlists_company_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "shortlists_created_by_fkey"
		}).onDelete("set null"),
	check("shortlists_name_check", sql`((char_length(name) >= 1) AND (char_length(name) <= 80)) AND (name = TRIM(BOTH FROM name))`),
]);

export const candidateInvites = pgTable("candidate_invites", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	postingId: uuid("posting_id").notNull(),
	companyId: uuid("company_id").notNull(),
	candidateId: uuid("candidate_id").notNull(),
	recruiterId: uuid("recruiter_id"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("candidate_invites_candidate").using("btree", table.candidateId.asc().nullsLast().op("uuid_ops"), table.createdAt.desc().nullsFirst().op("uuid_ops")),
	index("candidate_invites_recruiter").using("btree", table.recruiterId.asc().nullsLast().op("timestamptz_ops"), table.createdAt.desc().nullsFirst().op("timestamptz_ops")),
	foreignKey({
			columns: [table.candidateId],
			foreignColumns: [users.id],
			name: "candidate_invites_candidate_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.companyId],
			foreignColumns: [companies.id],
			name: "candidate_invites_company_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.postingId],
			foreignColumns: [jobPostings.id],
			name: "candidate_invites_posting_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.recruiterId],
			foreignColumns: [users.id],
			name: "candidate_invites_recruiter_id_fkey"
		}).onDelete("set null"),
	unique("candidate_invites_posting_id_candidate_id_key").on(table.postingId, table.candidateId),
]);

export const interviews = pgTable("interviews", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	candidateId: uuid("candidate_id").notNull(),
	kind: text().notNull(),
	track: text().notNull(),
	postingId: uuid("posting_id"),
	status: text().default('created').notNull(),
	roomName: text("room_name").notNull(),
	agentKeyHash: text("agent_key_hash").notNull(),
	shareResults: boolean("share_results").default(false).notNull(),
	shareRecording: boolean("share_recording").default(false).notNull(),
	model: text(),
	startedAt: timestamp("started_at", { withTimezone: true, mode: 'string' }),
	endedAt: timestamp("ended_at", { withTimezone: true, mode: 'string' }),
	durationS: integer("duration_s"),
	endReason: text("end_reason"),
	transcript: jsonb().default([]).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	plan: jsonb(),
	scoreStatus: text("score_status"),
	scoringStartedAt: timestamp("scoring_started_at", { withTimezone: true, mode: 'string' }),
	score: smallint(),
	scorecard: jsonb(),
	scoredAt: timestamp("scored_at", { withTimezone: true, mode: 'string' }),
	recordingStatus: text("recording_status"),
	recordingPath: text("recording_path"),
	recordingMediaType: text("recording_media_type"),
	recordingBytes: integer("recording_bytes"),
	recordingRequestedAt: timestamp("recording_requested_at", { withTimezone: true, mode: 'string' }),
	recordingSavedAt: timestamp("recording_saved_at", { withTimezone: true, mode: 'string' }),
	proctoringStartedAt: timestamp("proctoring_started_at", { withTimezone: true, mode: 'string' }),
	proctoringChecks: text("proctoring_checks").array(),
	integrity: text(),
	integrityReview: text("integrity_review"),
	integrityReviewNote: text("integrity_review_note"),
	integrityReviewedBy: uuid("integrity_reviewed_by"),
	integrityReviewedAt: timestamp("integrity_reviewed_at", { withTimezone: true, mode: 'string' }),
	jobId: uuid("job_id"),
	jobTitle: text("job_title"),
	jobCompany: text("job_company"),
}, (table) => [
	index("interviews_candidate").using("btree", table.candidateId.asc().nullsLast().op("uuid_ops"), table.createdAt.desc().nullsFirst().op("timestamptz_ops")),
	index("interviews_integrity_queue").using("btree", table.endedAt.asc().nullsLast().op("timestamptz_ops")).where(sql`((integrity = 'needs_review'::text) AND (integrity_review IS NULL))`),
	index("interviews_job").using("btree", table.jobId.asc().nullsLast().op("uuid_ops")).where(sql`(job_id IS NOT NULL)`),
	index("interviews_job_posting").using("btree", table.postingId.asc().nullsLast().op("uuid_ops"), table.candidateId.asc().nullsLast().op("uuid_ops")).where(sql`(kind = 'job'::text)`),
	index("interviews_recordings_kept").using("btree", sql`COALESCE(recording_saved_at, recording_requested_at)`).where(sql`(recording_status = ANY (ARRAY['uploading'::text, 'ready'::text, 'failed'::text]))`),
	index("interviews_verified").using("btree", table.candidateId.asc().nullsLast().op("uuid_ops"), table.endedAt.desc().nullsFirst().op("timestamptz_ops")).where(sql`((kind = 'verification'::text) AND (status = 'completed'::text) AND (score_status = 'done'::text))`),
	foreignKey({
			columns: [table.candidateId],
			foreignColumns: [users.id],
			name: "interviews_candidate_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.integrityReviewedBy],
			foreignColumns: [users.id],
			name: "interviews_integrity_reviewed_by_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.jobId],
			foreignColumns: [jobs.id],
			name: "interviews_job_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.postingId],
			foreignColumns: [jobPostings.id],
			name: "interviews_posting_id_fkey"
		}).onDelete("set null"),
	unique("interviews_room_name_key").on(table.roomName),
	pgPolicy("interviews: candidates read their own", { as: "permissive", for: "select", to: ["authenticated"], using: sql`(candidate_id = ( SELECT auth.uid() AS uid))` }),
	check("interviews_agent_key_hash_check", sql`agent_key_hash ~ '^[0-9a-f]{64}$'::text`),
	check("interviews_check", sql`(kind <> 'practice'::text) OR (NOT share_results)`),
	check("interviews_check1", sql`(kind <> 'practice'::text) OR (NOT share_recording)`),
	check("interviews_duration_s_check", sql`duration_s >= 0`),
	check("interviews_end_reason_check", sql`char_length(end_reason) <= 60`),
	check("interviews_integrity_check", sql`integrity = ANY (ARRAY['clear'::text, 'minor'::text, 'needs_review'::text])`),
	check("interviews_integrity_review_check", sql`integrity_review = ANY (ARRAY['cleared'::text, 'upheld'::text])`),
	check("interviews_integrity_review_note_check", sql`char_length(integrity_review_note) <= 500`),
	check("interviews_integrity_reviewed", sql`(integrity_review IS NULL) OR (integrity_reviewed_at IS NOT NULL)`),
	check("interviews_integrity_upheld_note", sql`(integrity_review IS DISTINCT FROM 'upheld'::text) OR (COALESCE(char_length(integrity_review_note), 0) > 0)`),
	check("interviews_job_company_check", sql`char_length(job_company) <= 200`),
	check("interviews_job_title_check", sql`char_length(job_title) <= 300`),
	check("interviews_job_track", sql`(kind <> 'job'::text) OR (track = 'job'::text)`),
	check("interviews_kind_check", sql`kind = ANY (ARRAY['practice'::text, 'verification'::text, 'job'::text])`),
	check("interviews_model_check", sql`char_length(model) <= 120`),
	check("interviews_plan_check", sql`(plan IS NULL) OR ((jsonb_typeof(plan) = 'object'::text) AND (pg_column_size(plan) <= 65536))`),
	check("interviews_proctoring_checks_check", sql`proctoring_checks <@ ARRAY['face'::text, 'phone'::text, 'tab'::text, 'fullscreen'::text]`),
	check("interviews_recording_bytes_check", sql`recording_bytes >= 0`),
	check("interviews_recording_media_type_check", sql`recording_media_type = ANY (ARRAY['video/webm'::text, 'video/mp4'::text])`),
	check("interviews_recording_path_check", sql`char_length(recording_path) <= 200`),
	check("interviews_recording_saved", sql`(recording_status IS DISTINCT FROM 'ready'::text) OR ((recording_path IS NOT NULL) AND (recording_saved_at IS NOT NULL))`),
	check("interviews_recording_status_check", sql`recording_status = ANY (ARRAY['uploading'::text, 'ready'::text, 'failed'::text, 'deleted'::text])`),
	check("interviews_room_name_check", sql`(char_length(room_name) >= 1) AND (char_length(room_name) <= 100)`),
	check("interviews_score_check", sql`(score >= 0) AND (score <= 100)`),
	check("interviews_score_status_check", sql`score_status = ANY (ARRAY['scoring'::text, 'done'::text, 'failed'::text, 'skipped'::text])`),
	check("interviews_scorecard_check", sql`(scorecard IS NULL) OR ((jsonb_typeof(scorecard) = 'object'::text) AND (pg_column_size(scorecard) <= 65536))`),
	check("interviews_scored_has_scorecard", sql`(score_status IS DISTINCT FROM 'done'::text) OR ((score IS NOT NULL) AND (scorecard IS NOT NULL) AND (scored_at IS NOT NULL))`),
	check("interviews_status_check", sql`status = ANY (ARRAY['created'::text, 'live'::text, 'completed'::text, 'no_show'::text, 'failed'::text, 'abandoned'::text])`),
	check("interviews_track_check", sql`track = ANY (ARRAY['behavioral'::text, 'technical'::text, 'global_fit'::text, 'career_coach'::text, 'job'::text])`),
	check("interviews_transcript_check", sql`(jsonb_typeof(transcript) = 'array'::text) AND (pg_column_size(transcript) <= 524288)`),
	check("interviews_verification_not_job", sql`(kind <> 'verification'::text) OR (track <> 'job'::text)`),
]);

export const applications = pgTable("applications", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	postingId: uuid("posting_id").notNull(),
	companyId: uuid("company_id").notNull(),
	candidateId: uuid("candidate_id").notNull(),
	cvVersionId: uuid("cv_version_id"),
	note: text(),
	answers: jsonb().default([]).notNull(),
	stage: text().default('new').notNull(),
	stageChangedAt: timestamp("stage_changed_at", { withTimezone: true, mode: 'string' }),
	withdrawnAt: timestamp("withdrawn_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	interviewId: uuid("interview_id"),
}, (table) => [
	index("applications_candidate").using("btree", table.candidateId.asc().nullsLast().op("uuid_ops"), table.createdAt.desc().nullsFirst().op("uuid_ops")),
	index("applications_company").using("btree", table.companyId.asc().nullsLast().op("uuid_ops")),
	index("applications_posting").using("btree", table.postingId.asc().nullsLast().op("timestamptz_ops"), table.createdAt.asc().nullsLast().op("timestamptz_ops")),
	foreignKey({
			columns: [table.candidateId],
			foreignColumns: [users.id],
			name: "applications_candidate_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.companyId],
			foreignColumns: [companies.id],
			name: "applications_company_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.cvVersionId],
			foreignColumns: [cvVersions.id],
			name: "applications_cv_version_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.interviewId],
			foreignColumns: [interviews.id],
			name: "applications_interview_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.postingId],
			foreignColumns: [jobPostings.id],
			name: "applications_posting_id_fkey"
		}).onDelete("cascade"),
	unique("applications_posting_id_candidate_id_key").on(table.postingId, table.candidateId),
	pgPolicy("applications: approved companies read theirs", { as: "permissive", for: "select", to: ["authenticated"], using: sql`((company_id = ( SELECT my_company_id() AS my_company_id)) AND (EXISTS ( SELECT 1
   FROM companies c
  WHERE ((c.id = applications.company_id) AND (c.status = 'approved'::text)))))` }),
	pgPolicy("applications: candidates read their own", { as: "permissive", for: "select", to: ["authenticated"] }),
	check("applications_answers_check", sql`(jsonb_typeof(answers) = 'array'::text) AND (jsonb_array_length(answers) <= 3)`),
	check("applications_note_check", sql`char_length(note) <= 1000`),
	check("applications_stage_check", sql`stage = ANY (ARRAY['new'::text, 'shortlisted'::text, 'rejected'::text, 'hired'::text])`),
]);

export const notifications = pgTable("notifications", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: uuid("user_id").notNull(),
	kind: text().notNull(),
	title: text().notNull(),
	body: text(),
	href: text(),
	readAt: timestamp("read_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("notifications_unread").using("btree", table.userId.asc().nullsLast().op("uuid_ops")).where(sql`(read_at IS NULL)`),
	index("notifications_user").using("btree", table.userId.asc().nullsLast().op("timestamptz_ops"), table.createdAt.desc().nullsFirst().op("timestamptz_ops")),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "notifications_user_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("notifications: mark own as read", { as: "permissive", for: "update", to: ["authenticated"], using: sql`(user_id = ( SELECT auth.uid() AS uid))`, withCheck: sql`(user_id = ( SELECT auth.uid() AS uid))`  }),
	pgPolicy("notifications: read own", { as: "permissive", for: "select", to: ["authenticated"] }),
	check("notifications_body_check", sql`char_length(body) <= 500`),
	check("notifications_href_check", sql`(href ~ '^/[A-Za-z0-9/_?=&.#-]*$'::text) AND (char_length(href) <= 300)`),
	check("notifications_kind_check", sql`kind = ANY (ARRAY['application_status'::text, 'new_application'::text, 'company_approved'::text, 'company_rejected'::text, 'colleague_joined'::text, 'job_invite'::text, 'interview_reviewed'::text, 'programme_question'::text])`),
	check("notifications_title_check", sql`(char_length(title) >= 1) AND (char_length(title) <= 300)`),
]);

export const interviewProctoringEvents = pgTable("interview_proctoring_events", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	interviewId: uuid("interview_id").notNull(),
	kind: text().notNull(),
	atS: integer("at_s").notNull(),
	durationS: integer("duration_s").notNull(),
	snapshotPath: text("snapshot_path"),
	snapshotDeletedAt: timestamp("snapshot_deleted_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("interview_proctoring_events_interview").using("btree", table.interviewId.asc().nullsLast().op("int4_ops"), table.atS.asc().nullsLast().op("int4_ops")),
	index("interview_proctoring_events_snapshots").using("btree", table.createdAt.asc().nullsLast().op("timestamptz_ops")).where(sql`(snapshot_path IS NOT NULL)`),
	foreignKey({
			columns: [table.interviewId],
			foreignColumns: [interviews.id],
			name: "interview_proctoring_events_interview_id_fkey"
		}).onDelete("cascade"),
	check("interview_proctoring_events_at_s_check", sql`(at_s >= 0) AND (at_s <= 7200)`),
	check("interview_proctoring_events_duration_s_check", sql`(duration_s >= 0) AND (duration_s <= 7200)`),
	check("interview_proctoring_events_kind_check", sql`kind = ANY (ARRAY['no_face'::text, 'several_faces'::text, 'looking_away'::text, 'phone'::text, 'camera_covered'::text, 'camera_off'::text, 'tab_hidden'::text, 'focus_lost'::text, 'fullscreen_exit'::text])`),
	check("interview_proctoring_events_snapshot_path_check", sql`char_length(snapshot_path) <= 200`),
]);

export const candidateSearches = pgTable("candidate_searches", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	recruiterId: uuid("recruiter_id").notNull(),
	companyId: uuid("company_id").notNull(),
	postingId: uuid("posting_id"),
	query: text().notNull(),
	filters: jsonb().default({}).notNull(),
	understood: jsonb().default({}).notNull(),
	fingerprint: text().notNull(),
	semantic: boolean().notNull(),
	results: integer().default(0).notNull(),
	rerankStartedAt: timestamp("rerank_started_at", { withTimezone: true, mode: 'string' }),
	rerankedAt: timestamp("reranked_at", { withTimezone: true, mode: 'string' }),
	rerankError: text("rerank_error"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("candidate_searches_created").using("btree", table.createdAt.asc().nullsLast().op("timestamptz_ops")),
	index("candidate_searches_recruiter_time").using("btree", table.recruiterId.asc().nullsLast().op("timestamptz_ops"), table.createdAt.desc().nullsFirst().op("timestamptz_ops")),
	foreignKey({
			columns: [table.companyId],
			foreignColumns: [companies.id],
			name: "candidate_searches_company_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.postingId],
			foreignColumns: [jobPostings.id],
			name: "candidate_searches_posting_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.recruiterId],
			foreignColumns: [users.id],
			name: "candidate_searches_recruiter_id_fkey"
		}).onDelete("cascade"),
	check("candidate_searches_filters_check", sql`(jsonb_typeof(filters) = 'object'::text) AND (pg_column_size(filters) <= 4096)`),
	check("candidate_searches_fingerprint_check", sql`char_length(fingerprint) <= 64`),
	check("candidate_searches_query_check", sql`char_length(query) <= 300`),
	check("candidate_searches_rerank_error_check", sql`char_length(rerank_error) <= 300`),
	check("candidate_searches_understood_check", sql`(jsonb_typeof(understood) = 'object'::text) AND (pg_column_size(understood) <= 4096)`),
]);

export const candidateSearch = pgTable("candidate_search", {
	userId: uuid("user_id").primaryKey().notNull(),
	listed: boolean().default(false).notNull(),
	cvVersionId: uuid("cv_version_id"),
	headline: text(),
	skills: text().array().default([""]).notNull(),
	languages: text().array().default([""]).notNull(),
	yearsExperience: numeric("years_experience", { precision: 3, scale:  1 }),
	document: text(),
	documentHash: text("document_hash"),
	embedding: halfvec("embedding", { dimensions: 768 }),
	requestedAt: timestamp("requested_at", { withTimezone: true, mode: 'string' }),
	indexedAt: timestamp("indexed_at", { withTimezone: true, mode: 'string' }),
	lastError: text("last_error"),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("candidate_search_requested").using("btree", table.requestedAt.asc().nullsLast().op("timestamptz_ops")).where(sql`(requested_at IS NOT NULL)`),
	index("candidate_search_skills").using("gin", table.skills.asc().nullsLast().op("array_ops")),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [candidates.userId],
			name: "candidate_search_user_id_fkey"
		}).onDelete("cascade"),
	pgPolicy("candidate_search: candidates read their own status", { as: "permissive", for: "select", to: ["authenticated"], using: sql`(user_id = ( SELECT auth.uid() AS uid))` }),
	check("candidate_search_document_check", sql`char_length(document) <= 4000`),
	check("candidate_search_document_hash_check", sql`char_length(document_hash) <= 64`),
	check("candidate_search_headline_check", sql`char_length(headline) <= 200`),
	check("candidate_search_languages_check", sql`cardinality(languages) <= 20`),
	check("candidate_search_last_error_check", sql`char_length(last_error) <= 300`),
	check("candidate_search_listed_needs_embedding", sql`(NOT listed) OR ((embedding IS NOT NULL) AND (cv_version_id IS NOT NULL))`),
	check("candidate_search_skills_check", sql`cardinality(skills) <= 60`),
	check("candidate_search_years_experience_check", sql`(years_experience >= (0)::numeric) AND (years_experience <= (60)::numeric)`),
]);

export const newsletterNotes = pgTable("newsletter_notes", {
	issueDate: date("issue_date").primaryKey().notNull(),
	body: text().notNull(),
	updatedBy: uuid("updated_by"),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "newsletter_notes_updated_by_fkey"
		}).onDelete("set null"),
	check("newsletter_notes_body_check", sql`(char_length(btrim(body)) >= 1) AND (char_length(btrim(body)) <= 1000)`),
	check("newsletter_notes_issue_date_check", sql`EXTRACT(isodow FROM issue_date) = (2)::numeric`),
]);

export const customerSourceVisits = pgTable("customer_source_visits", {
	sourceId: uuid("source_id").notNull(),
	day: date().notNull(),
	visits: integer().default(0).notNull(),
}, (table) => [
	foreignKey({
			columns: [table.sourceId],
			foreignColumns: [customerSources.id],
			name: "customer_source_visits_source_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.sourceId, table.day], name: "customer_source_visits_pkey"}),
	check("customer_source_visits_visits_check", sql`visits >= 0`),
]);

export const emailedJobs = pgTable("emailed_jobs", {
	userId: uuid("user_id").notNull(),
	jobId: uuid("job_id").notNull(),
	sentAt: timestamp("sent_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("emailed_jobs_job").using("btree", table.jobId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.jobId],
			foreignColumns: [jobs.id],
			name: "emailed_jobs_job_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "emailed_jobs_user_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.userId, table.jobId], name: "emailed_jobs_pkey"}),
]);

export const emailPreferences = pgTable("email_preferences", {
	userId: uuid("user_id").notNull(),
	category: text().notNull(),
	enabled: boolean().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "email_preferences_user_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.userId, table.category], name: "email_preferences_pkey"}),
	check("email_preferences_category_check", sql`category = ANY (ARRAY['application_updates'::text, 'job_invites'::text, 'applicant_digest'::text, 'review_digest'::text])`),
]);

export const jobSaves = pgTable("job_saves", {
	userId: uuid("user_id").default(sql`auth.uid()`).notNull(),
	jobId: uuid("job_id").notNull(),
	state: text().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("job_saves_job").using("btree", table.jobId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.jobId],
			foreignColumns: [jobs.id],
			name: "job_saves_job_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "job_saves_user_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.userId, table.jobId], name: "job_saves_pkey"}),
	pgPolicy("job_saves: candidates add their own", { as: "permissive", for: "insert", to: ["authenticated"], withCheck: sql`((user_id = ( SELECT auth.uid() AS uid)) AND (( SELECT my_role() AS my_role) = 'candidate'::app_role))`  }),
	pgPolicy("job_saves: candidates change their own", { as: "permissive", for: "update", to: ["authenticated"] }),
	pgPolicy("job_saves: candidates read their own", { as: "permissive", for: "select", to: ["authenticated"] }),
	pgPolicy("job_saves: candidates remove their own", { as: "permissive", for: "delete", to: ["authenticated"] }),
	check("job_saves_state_check", sql`state = ANY (ARRAY['saved'::text, 'hidden'::text])`),
]);

export const shortlistCandidates = pgTable("shortlist_candidates", {
	shortlistId: uuid("shortlist_id").notNull(),
	candidateId: uuid("candidate_id").notNull(),
	addedBy: uuid("added_by"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("shortlist_candidates_candidate").using("btree", table.candidateId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.addedBy],
			foreignColumns: [users.id],
			name: "shortlist_candidates_added_by_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.candidateId],
			foreignColumns: [users.id],
			name: "shortlist_candidates_candidate_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.shortlistId],
			foreignColumns: [shortlists.id],
			name: "shortlist_candidates_shortlist_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.shortlistId, table.candidateId], name: "shortlist_candidates_pkey"}),
]);

export const newsletterTips = pgTable("newsletter_tips", {
	userId: uuid("user_id").notNull(),
	issueDate: date("issue_date").notNull(),
	about: text().notNull(),
	title: text().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "newsletter_tips_user_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.userId, table.issueDate], name: "newsletter_tips_pkey"}),
	check("newsletter_tips_about_check", sql`about = ANY (ARRAY['cv'::text, 'interview'::text])`),
	check("newsletter_tips_title_check", sql`(char_length(title) >= 1) AND (char_length(title) <= 120)`),
]);

export const candidateSearchResults = pgTable("candidate_search_results", {
	searchId: uuid("search_id").notNull(),
	candidateId: uuid("candidate_id").notNull(),
	rank: integer().notNull(),
	similarity: real().notNull(),
	fit: smallint(),
	reason: text(),
}, (table) => [
	index("candidate_search_results_candidate").using("btree", table.candidateId.asc().nullsLast().op("uuid_ops")),
	index("candidate_search_results_rank").using("btree", table.searchId.asc().nullsLast().op("uuid_ops"), table.rank.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.candidateId],
			foreignColumns: [users.id],
			name: "candidate_search_results_candidate_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.searchId],
			foreignColumns: [candidateSearches.id],
			name: "candidate_search_results_search_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.searchId, table.candidateId], name: "candidate_search_results_pkey"}),
	check("candidate_search_results_fit_check", sql`(fit >= 0) AND (fit <= 100)`),
	check("candidate_search_results_rank_check", sql`rank >= 1`),
	check("candidate_search_results_reason_check", sql`char_length(reason) <= 300`),
]);

export const jobMatches = pgTable("job_matches", {
	userId: uuid("user_id").notNull(),
	jobId: uuid("job_id").notNull(),
	rank: integer().notNull(),
	score: real().notNull(),
	label: text(),
	reason: text(),
	reranked: boolean().default(false).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("job_matches_job").using("btree", table.jobId.asc().nullsLast().op("uuid_ops")),
	index("job_matches_user_rank").using("btree", table.userId.asc().nullsLast().op("uuid_ops"), table.rank.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.jobId],
			foreignColumns: [jobs.id],
			name: "job_matches_job_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "job_matches_user_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.userId, table.jobId], name: "job_matches_pkey"}),
	pgPolicy("job_matches: candidates read their own", { as: "permissive", for: "select", to: ["authenticated"], using: sql`(user_id = ( SELECT auth.uid() AS uid))` }),
	check("job_matches_label_check", sql`label = ANY (ARRAY['strong'::text, 'good'::text, 'partial'::text])`),
	check("job_matches_rank_check", sql`rank >= 1`),
	check("job_matches_reason_check", sql`char_length(reason) <= 300`),
	check("job_matches_score_check", sql`(score >= (0)::double precision) AND (score <= (1)::double precision)`),
]);

export const customerListRows = pgTable("customer_list_rows", {
	listId: uuid("list_id").notNull(),
	rowKey: text("row_key").notNull(),
	line: integer().notNull(),
	status: text().notNull(),
	problems: text().array().default([""]).notNull(),
	details: jsonb(),
	enrolmentId: uuid("enrolment_id"),
	firstSeenAt: timestamp("first_seen_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	lastSeenAt: timestamp("last_seen_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	missingSince: timestamp("missing_since", { withTimezone: true, mode: 'string' }),
	dismissedAt: timestamp("dismissed_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	index("customer_list_rows_enrolment").using("btree", table.enrolmentId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.enrolmentId],
			foreignColumns: [enrolments.id],
			name: "customer_list_rows_enrolment_id_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.listId],
			foreignColumns: [customerLists.id],
			name: "customer_list_rows_list_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.listId, table.rowKey], name: "customer_list_rows_pkey"}),
	check("customer_list_rows_line_check", sql`line >= 1`),
	check("customer_list_rows_row_key_check", sql`(char_length(row_key) >= 1) AND (char_length(row_key) <= 140)`),
	check("customer_list_rows_status_check", sql`status = ANY (ARRAY['added'::text, 'duplicate'::text, 'problem'::text, 'removed'::text])`),
]);
