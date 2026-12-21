/** Candidate PostgREST table names, first match wins. */
export const ENGAGEMENT_TABLES = ["engagements", "deals", "advisor_engagements"] as const;
export const CLIENT_TABLES = ["clients", "crm_clients", "advisor_clients"] as const;
export const UPLOAD_TABLES = ["portal_uploads", "client_portal_uploads", "client_documents", "documents"] as const;
export const INBOX_TABLES = ["inbox_items", "advisor_inbox", "inbox_messages"] as const;
export const APPROVAL_TABLES = ["approvals", "document_approvals", "approval_requests", "deal_approvals"] as const;