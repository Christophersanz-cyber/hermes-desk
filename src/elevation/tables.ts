/** Candidate PostgREST table names, first match wins. */
export const ENGAGEMENT_TABLES = ["deals", "engagements", "advisor_engagements"] as const;
export const CLIENT_TABLES = ["entities", "clients", "crm_clients", "advisor_clients"] as const;
export const DOCUMENT_TABLES = ["documents"] as const;
export const UPLOAD_TABLES = ["portal_uploads", "client_portal_uploads", "client_documents"] as const;
export const INBOX_TABLES = ["inbox_items", "advisor_inbox", "inbox_messages"] as const;
export const APPROVAL_TABLES = ["workflow_gate_decisions", "approvals", "document_approvals", "approval_requests", "deal_approvals"] as const;
export const ACTIVITY_TABLES = ["activity_events"] as const;
export const LIBRARY_TABLES = ["library_items"] as const;
export const PARTICIPANT_TABLES = ["deal_participants"] as const;
export const ENTITY_TABLES = ["entities"] as const;
export const WORKFLOW_TABLES = ["workflows"] as const;
export const WORKFLOW_VERSION_TABLES = ["workflow_versions"] as const;
export const PORTAL_ACCESS_TABLES = ["portal_access"] as const;
export const PORTAL_INVITATION_TABLES = ["portal_invitations"] as const;
export const PORTAL_EVENT_TABLES = ["portal_access_events"] as const;
export const WORKSPACE_MEMBER_TABLES = ["workspace_members"] as const;