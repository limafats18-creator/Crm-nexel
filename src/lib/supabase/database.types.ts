/**
 * Tipos do banco — ARQUIVO GERADO. Não editar à mão.
 *
 * Gerado por `npm run db:types` a partir do Postgres em execução.
 * Commitar junto das migrações: os tipos do cliente Supabase
 * precisam refletir o schema real.
 *
 * @generated
 */

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type app_role = "owner" | "admin" | "editor" | "client";
export type approval_entity = "demand" | "delivery" | "contract" | "invoice_item" | "onboarding_form";
export type approval_status = "pending" | "approved" | "rejected" | "cancelled";
export type billing_cycle = "monthly" | "quarterly" | "biannual" | "yearly" | "once";
export type client_status = "prospect" | "active" | "onboarding" | "churned" | "inactive";
export type comment_visibility = "internal" | "client";
export type content_format = "reels" | "tiktok" | "instagram_post" | "story" | "youtube" | "carousel" | "copy" | "art";
export type contract_status = "draft" | "sent" | "awaiting_signature" | "signed" | "active" | "suspended" | "cancelled" | "expired";
export type contract_type = "retainer" | "project" | "licensing" | "media_buy";
export type demand_priority = "baixa" | "media" | "alta" | "urgente";
export type demand_source = "portal" | "interno" | "email" | "formulario";
export type demand_type = "video" | "foto" | "post" | "carrossel" | "copy" | "arte" | "site" | "outro";
export type expense_status = "rascunho" | "pendente" | "paga" | "vencida" | "cancelada";
export type file_visibility = "internal" | "client";
export type invoice_source = "contract_cycle" | "excess" | "project" | "manual";
export type invoice_status = "rascunho" | "emitida" | "vencida" | "paga" | "parcial" | "cancelada";
export type onboarding_status = "pending" | "sent" | "in_progress" | "submitted" | "approved";
export type retention_action = "archive" | "purge" | "block";
export type retention_legal_basis = "fiscal" | "legal" | "contractual" | "operational" | "lgpd" | "audit";
export type task_status = "todo" | "doing" | "review" | "done" | "blocked";
export type user_status = "active" | "invited" | "suspended";

export type Database = {
  public: {
    Tables: {
      app_users: {
        Row: {
        id: string,
        organization_id: string,
        email: string,
        full_name: string,
        avatar_file_id: string | null,
        phone: string | null,
        job_title: string | null,
        role: app_role,
        status: user_status,
        default_client_id: string | null,
        created_at: string,
        updated_at: string,
        deleted_at: string | null,

        };
        Insert: {
        id: string,
        organization_id: string,
        email: string,
        full_name: string,
        avatar_file_id: string | null,
        phone: string | null,
        job_title: string | null,
        role: app_role,
        status?: user_status,
        default_client_id: string | null,
        created_at?: string,
        updated_at?: string,
        deleted_at: string | null,

        };
        Update: {
        id?: string,
        organization_id?: string,
        email?: string,
        full_name?: string,
        avatar_file_id?: string | null,
        phone?: string | null,
        job_title?: string | null,
        role?: app_role,
        status?: user_status,
        default_client_id?: string | null,
        created_at?: string,
        updated_at?: string,
        deleted_at?: string | null,

        };
        Relationships: [
        {
          foreignKeyName: "app_users_organization_id_fkey"
          columns: ["organization_id"]
          isOneToOne: false
          referencedRelation: "organizations"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "app_users_default_client_id_fkey"
          columns: ["default_client_id"]
          isOneToOne: false
          referencedRelation: "clients"
          referencedColumns: ["id"]
        },
        ];
      };
      approvals: {
        Row: {
        id: string,
        organization_id: string,
        entity_type: approval_entity,
        entity_id: string,
        approver_user_id: string | null,
        requested_by: string | null,
        status: approval_status,
        decision_note: string | null,
        decided_at: string | null,
        decided_by: string | null,
        blocks_billing: boolean,
        is_client_approval: boolean,
        created_at: string,
        updated_at: string,

        };
        Insert: {
        id?: string,
        organization_id: string,
        entity_type: approval_entity,
        entity_id: string,
        approver_user_id: string | null,
        requested_by: string | null,
        status?: approval_status,
        decision_note: string | null,
        decided_at: string | null,
        decided_by: string | null,
        blocks_billing?: boolean,
        is_client_approval?: boolean,
        created_at?: string,
        updated_at?: string,

        };
        Update: {
        id?: string,
        organization_id?: string,
        entity_type?: approval_entity,
        entity_id?: string,
        approver_user_id?: string | null,
        requested_by?: string | null,
        status?: approval_status,
        decision_note?: string | null,
        decided_at?: string | null,
        decided_by?: string | null,
        blocks_billing?: boolean,
        is_client_approval?: boolean,
        created_at?: string,
        updated_at?: string,

        };
        Relationships: [
        {
          foreignKeyName: "approvals_organization_id_fkey"
          columns: ["organization_id"]
          isOneToOne: false
          referencedRelation: "organizations"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "approvals_approver_user_id_fkey"
          columns: ["approver_user_id"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "approvals_requested_by_fkey"
          columns: ["requested_by"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "approvals_decided_by_fkey"
          columns: ["decided_by"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        ];
      };
      audit_log: {
        Row: {
        id: string,
        organization_id: string | null,
        actor_user_id: string | null,
        action: string,
        entity_type: string,
        entity_id: string | null,
        before_state: Json | null,
        after_state: Json | null,
        ip: string | null,
        user_agent: string | null,
        created_at: string,

        };
        Insert: {
        id?: string,
        organization_id: string | null,
        actor_user_id: string | null,
        action: string,
        entity_type: string,
        entity_id: string | null,
        before_state: Json | null,
        after_state: Json | null,
        ip: string | null,
        user_agent: string | null,
        created_at?: string,

        };
        Update: {
        id?: string,
        organization_id?: string | null,
        actor_user_id?: string | null,
        action?: string,
        entity_type?: string,
        entity_id?: string | null,
        before_state?: Json | null,
        after_state?: Json | null,
        ip?: string | null,
        user_agent?: string | null,
        created_at?: string,

        };
        Relationships: [
        {
          foreignKeyName: "audit_log_organization_id_fkey"
          columns: ["organization_id"]
          isOneToOne: false
          referencedRelation: "organizations"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "audit_log_actor_user_id_fkey"
          columns: ["actor_user_id"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        ];
      };
      client_contacts: {
        Row: {
        id: string,
        client_id: string,
        name: string,
        email: string,
        phone: string | null,
        whatsapp: string | null,
        role_title: string | null,
        is_primary: boolean,
        app_user_id: string | null,
        can_submit_demand: boolean,
        can_approve: boolean,
        created_at: string,
        updated_at: string,
        deleted_at: string | null,

        };
        Insert: {
        id?: string,
        client_id: string,
        name: string,
        email: string,
        phone: string | null,
        whatsapp: string | null,
        role_title: string | null,
        is_primary?: boolean,
        app_user_id: string | null,
        can_submit_demand?: boolean,
        can_approve?: boolean,
        created_at?: string,
        updated_at?: string,
        deleted_at: string | null,

        };
        Update: {
        id?: string,
        client_id?: string,
        name?: string,
        email?: string,
        phone?: string | null,
        whatsapp?: string | null,
        role_title?: string | null,
        is_primary?: boolean,
        app_user_id?: string | null,
        can_submit_demand?: boolean,
        can_approve?: boolean,
        created_at?: string,
        updated_at?: string,
        deleted_at?: string | null,

        };
        Relationships: [
        {
          foreignKeyName: "client_contacts_client_id_fkey"
          columns: ["client_id"]
          isOneToOne: false
          referencedRelation: "clients"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "client_contacts_app_user_id_fkey"
          columns: ["app_user_id"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        ];
      };
      client_settings: {
        Row: {
        client_id: string,
        timezone: string,
        notification_email: boolean,
        notification_whatsapp: boolean,
        approval_required: boolean,
        sla_policy: Json,
        created_at: string,
        updated_at: string,

        };
        Insert: {
        client_id: string,
        timezone?: string,
        notification_email?: boolean,
        notification_whatsapp?: boolean,
        approval_required?: boolean,
        sla_policy?: Json,
        created_at?: string,
        updated_at?: string,

        };
        Update: {
        client_id?: string,
        timezone?: string,
        notification_email?: boolean,
        notification_whatsapp?: boolean,
        approval_required?: boolean,
        sla_policy?: Json,
        created_at?: string,
        updated_at?: string,

        };
        Relationships: [
        {
          foreignKeyName: "client_settings_client_id_fkey"
          columns: ["client_id"]
          isOneToOne: false
          referencedRelation: "clients"
          referencedColumns: ["id"]
        },
        ];
      };
      clients: {
        Row: {
        id: string,
        organization_id: string,
        name: string,
        legal_name: string | null,
        document_type: string | null,
        document: string | null,
        segment: string | null,
        description: string | null,
        logo_file_id: string | null,
        status: client_status,
        onboarded_at: string | null,
        contract_start_date: string | null,
        contract_end_date: string | null,
        created_at: string,
        updated_at: string,
        deleted_at: string | null,

        };
        Insert: {
        id?: string,
        organization_id: string,
        name: string,
        legal_name: string | null,
        document_type: string | null,
        document: string | null,
        segment: string | null,
        description: string | null,
        logo_file_id: string | null,
        status?: client_status,
        onboarded_at: string | null,
        contract_start_date: string | null,
        contract_end_date: string | null,
        created_at?: string,
        updated_at?: string,
        deleted_at: string | null,

        };
        Update: {
        id?: string,
        organization_id?: string,
        name?: string,
        legal_name?: string | null,
        document_type?: string | null,
        document?: string | null,
        segment?: string | null,
        description?: string | null,
        logo_file_id?: string | null,
        status?: client_status,
        onboarded_at?: string | null,
        contract_start_date?: string | null,
        contract_end_date?: string | null,
        created_at?: string,
        updated_at?: string,
        deleted_at?: string | null,

        };
        Relationships: [
        {
          foreignKeyName: "clients_organization_id_fkey"
          columns: ["organization_id"]
          isOneToOne: false
          referencedRelation: "organizations"
          referencedColumns: ["id"]
        },
        ];
      };
      comments: {
        Row: {
        id: string,
        organization_id: string,
        client_id: string | null,
        entity_type: string,
        entity_id: string,
        author_user_id: string,
        body: string,
        parent_id: string | null,
        visibility: comment_visibility,
        is_resolved: boolean,
        resolved_at: string | null,
        resolved_by: string | null,
        created_at: string,
        updated_at: string,
        deleted_at: string | null,

        };
        Insert: {
        id?: string,
        organization_id: string,
        client_id: string | null,
        entity_type: string,
        entity_id: string,
        author_user_id: string,
        body: string,
        parent_id: string | null,
        visibility?: comment_visibility,
        is_resolved?: boolean,
        resolved_at: string | null,
        resolved_by: string | null,
        created_at?: string,
        updated_at?: string,
        deleted_at: string | null,

        };
        Update: {
        id?: string,
        organization_id?: string,
        client_id?: string | null,
        entity_type?: string,
        entity_id?: string,
        author_user_id?: string,
        body?: string,
        parent_id?: string | null,
        visibility?: comment_visibility,
        is_resolved?: boolean,
        resolved_at?: string | null,
        resolved_by?: string | null,
        created_at?: string,
        updated_at?: string,
        deleted_at?: string | null,

        };
        Relationships: [
        {
          foreignKeyName: "comments_organization_id_fkey"
          columns: ["organization_id"]
          isOneToOne: false
          referencedRelation: "organizations"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "comments_client_id_fkey"
          columns: ["client_id"]
          isOneToOne: false
          referencedRelation: "clients"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "comments_author_user_id_fkey"
          columns: ["author_user_id"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "comments_parent_id_fkey"
          columns: ["parent_id"]
          isOneToOne: false
          referencedRelation: "comments"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "comments_resolved_by_fkey"
          columns: ["resolved_by"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        ];
      };
      contract_items: {
        Row: {
        id: string,
        contract_id: string,
        description: string,
        quantity: number | null,
        unit: string | null,
        unit_price: number | null,
        total: number | null,
        recurring: boolean,
        position: number,
        created_at: string,

        };
        Insert: {
        id?: string,
        contract_id: string,
        description: string,
        quantity: number | null,
        unit: string | null,
        unit_price: number | null,
        total: number | null,
        recurring?: boolean,
        position?: number,
        created_at?: string,

        };
        Update: {
        id?: string,
        contract_id?: string,
        description?: string,
        quantity?: number | null,
        unit?: string | null,
        unit_price?: number | null,
        total?: number | null,
        recurring?: boolean,
        position?: number,
        created_at?: string,

        };
        Relationships: [
        {
          foreignKeyName: "contract_items_contract_id_fkey"
          columns: ["contract_id"]
          isOneToOne: false
          referencedRelation: "contracts"
          referencedColumns: ["id"]
        },
        ];
      };
      contracts: {
        Row: {
        id: string,
        organization_id: string,
        client_id: string,
        number: string,
        title: string,
        type: contract_type,
        status: contract_status,
        start_date: string | null,
        end_date: string | null,
        base_value: number | null,
        currency: string,
        billing_cycle: billing_cycle,
        installments: number,
        renewal_type: string,
        auto_renew: boolean,
        renewal_notice_days: number | null,
        signed_at: string | null,
        signed_by_name: string | null,
        signed_by_email: string | null,
        created_by: string | null,
        created_at: string,
        updated_at: string,
        deleted_at: string | null,

        };
        Insert: {
        id?: string,
        organization_id: string,
        client_id: string,
        number: string,
        title: string,
        type?: contract_type,
        status?: contract_status,
        start_date: string | null,
        end_date: string | null,
        base_value: number | null,
        currency?: string,
        billing_cycle?: billing_cycle,
        installments?: number,
        renewal_type?: string,
        auto_renew?: boolean,
        renewal_notice_days: number | null,
        signed_at: string | null,
        signed_by_name: string | null,
        signed_by_email: string | null,
        created_by: string | null,
        created_at?: string,
        updated_at?: string,
        deleted_at: string | null,

        };
        Update: {
        id?: string,
        organization_id?: string,
        client_id?: string,
        number?: string,
        title?: string,
        type?: contract_type,
        status?: contract_status,
        start_date?: string | null,
        end_date?: string | null,
        base_value?: number | null,
        currency?: string,
        billing_cycle?: billing_cycle,
        installments?: number,
        renewal_type?: string,
        auto_renew?: boolean,
        renewal_notice_days?: number | null,
        signed_at?: string | null,
        signed_by_name?: string | null,
        signed_by_email?: string | null,
        created_by?: string | null,
        created_at?: string,
        updated_at?: string,
        deleted_at?: string | null,

        };
        Relationships: [
        {
          foreignKeyName: "contracts_organization_id_fkey"
          columns: ["organization_id"]
          isOneToOne: false
          referencedRelation: "organizations"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "contracts_client_id_fkey"
          columns: ["client_id"]
          isOneToOne: false
          referencedRelation: "clients"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "contracts_created_by_fkey"
          columns: ["created_by"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        ];
      };
      custom_role_permissions: {
        Row: {
        custom_role_id: string,
        permission_key: string,
        allowed: boolean,

        };
        Insert: {
        custom_role_id: string,
        permission_key: string,
        allowed?: boolean,

        };
        Update: {
        custom_role_id?: string,
        permission_key?: string,
        allowed?: boolean,

        };
        Relationships: [
        {
          foreignKeyName: "custom_role_permissions_custom_role_id_fkey"
          columns: ["custom_role_id"]
          isOneToOne: false
          referencedRelation: "custom_roles"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "custom_role_permissions_permission_key_fkey"
          columns: ["permission_key"]
          isOneToOne: false
          referencedRelation: "permissions"
          referencedColumns: ["key"]
        },
        ];
      };
      custom_roles: {
        Row: {
        id: string,
        organization_id: string,
        key: string,
        name: string,
        description: string | null,
        created_by: string | null,
        created_at: string,
        deleted_at: string | null,

        };
        Insert: {
        id?: string,
        organization_id: string,
        key: string,
        name: string,
        description: string | null,
        created_by: string | null,
        created_at?: string,
        deleted_at: string | null,

        };
        Update: {
        id?: string,
        organization_id?: string,
        key?: string,
        name?: string,
        description?: string | null,
        created_by?: string | null,
        created_at?: string,
        deleted_at?: string | null,

        };
        Relationships: [
        {
          foreignKeyName: "custom_roles_organization_id_fkey"
          columns: ["organization_id"]
          isOneToOne: false
          referencedRelation: "organizations"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "custom_roles_created_by_fkey"
          columns: ["created_by"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        ];
      };
      demand_events: {
        Row: {
        id: string,
        demand_id: string,
        event_type: string,
        from_stage_id: string | null,
        to_stage_id: string | null,
        actor_user_id: string | null,
        visibility: comment_visibility,
        note: string | null,
        payload: Json,
        created_at: string,

        };
        Insert: {
        id?: string,
        demand_id: string,
        event_type: string,
        from_stage_id: string | null,
        to_stage_id: string | null,
        actor_user_id: string | null,
        visibility?: comment_visibility,
        note: string | null,
        payload?: Json,
        created_at?: string,

        };
        Update: {
        id?: string,
        demand_id?: string,
        event_type?: string,
        from_stage_id?: string | null,
        to_stage_id?: string | null,
        actor_user_id?: string | null,
        visibility?: comment_visibility,
        note?: string | null,
        payload?: Json,
        created_at?: string,

        };
        Relationships: [
        {
          foreignKeyName: "demand_events_demand_id_fkey"
          columns: ["demand_id"]
          isOneToOne: false
          referencedRelation: "demands"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "demand_events_from_stage_id_fkey"
          columns: ["from_stage_id"]
          isOneToOne: false
          referencedRelation: "workflow_stages"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "demand_events_to_stage_id_fkey"
          columns: ["to_stage_id"]
          isOneToOne: false
          referencedRelation: "workflow_stages"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "demand_events_actor_user_id_fkey"
          columns: ["actor_user_id"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        ];
      };
      demand_tasks: {
        Row: {
        id: string,
        demand_id: string,
        title: string,
        description: string | null,
        assignee_user_id: string | null,
        status: task_status,
        position: number,
        due_date: string | null,
        estimated_hours: number | null,
        actual_hours: number | null,
        is_billable: boolean,
        completed_at: string | null,
        completed_by: string | null,
        created_by: string | null,
        created_at: string,
        updated_at: string,

        };
        Insert: {
        id?: string,
        demand_id: string,
        title: string,
        description: string | null,
        assignee_user_id: string | null,
        status?: task_status,
        position?: number,
        due_date: string | null,
        estimated_hours: number | null,
        actual_hours: number | null,
        is_billable?: boolean,
        completed_at: string | null,
        completed_by: string | null,
        created_by: string | null,
        created_at?: string,
        updated_at?: string,

        };
        Update: {
        id?: string,
        demand_id?: string,
        title?: string,
        description?: string | null,
        assignee_user_id?: string | null,
        status?: task_status,
        position?: number,
        due_date?: string | null,
        estimated_hours?: number | null,
        actual_hours?: number | null,
        is_billable?: boolean,
        completed_at?: string | null,
        completed_by?: string | null,
        created_by?: string | null,
        created_at?: string,
        updated_at?: string,

        };
        Relationships: [
        {
          foreignKeyName: "demand_tasks_demand_id_fkey"
          columns: ["demand_id"]
          isOneToOne: false
          referencedRelation: "demands"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "demand_tasks_assignee_user_id_fkey"
          columns: ["assignee_user_id"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "demand_tasks_completed_by_fkey"
          columns: ["completed_by"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "demand_tasks_created_by_fkey"
          columns: ["created_by"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        ];
      };
      demands: {
        Row: {
        id: string,
        organization_id: string,
        client_id: string,
        code: string,
        title: string,
        description: string | null,
        type: demand_type,
        priority: demand_priority,
        stage_id: string,
        source: demand_source,
        requester_contact_id: string | null,
        created_by: string | null,
        assignee_user_id: string | null,
        reviewer_user_id: string | null,
        due_date: string | null,
        started_at: string | null,
        completed_at: string | null,
        estimated_hours: number | null,
        actual_hours: number | null,
        position: number,
        client_visible: boolean,
        is_paused: boolean,
        created_at: string,
        updated_at: string,
        deleted_at: string | null,

        };
        Insert: {
        id?: string,
        organization_id: string,
        client_id: string,
        code: string,
        title: string,
        description: string | null,
        type?: demand_type,
        priority?: demand_priority,
        stage_id: string,
        source?: demand_source,
        requester_contact_id: string | null,
        created_by: string | null,
        assignee_user_id: string | null,
        reviewer_user_id: string | null,
        due_date: string | null,
        started_at: string | null,
        completed_at: string | null,
        estimated_hours: number | null,
        actual_hours: number | null,
        position?: number,
        client_visible?: boolean,
        is_paused?: boolean,
        created_at?: string,
        updated_at?: string,
        deleted_at: string | null,

        };
        Update: {
        id?: string,
        organization_id?: string,
        client_id?: string,
        code?: string,
        title?: string,
        description?: string | null,
        type?: demand_type,
        priority?: demand_priority,
        stage_id?: string,
        source?: demand_source,
        requester_contact_id?: string | null,
        created_by?: string | null,
        assignee_user_id?: string | null,
        reviewer_user_id?: string | null,
        due_date?: string | null,
        started_at?: string | null,
        completed_at?: string | null,
        estimated_hours?: number | null,
        actual_hours?: number | null,
        position?: number,
        client_visible?: boolean,
        is_paused?: boolean,
        created_at?: string,
        updated_at?: string,
        deleted_at?: string | null,

        };
        Relationships: [
        {
          foreignKeyName: "demands_organization_id_fkey"
          columns: ["organization_id"]
          isOneToOne: false
          referencedRelation: "organizations"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "demands_client_id_fkey"
          columns: ["client_id"]
          isOneToOne: false
          referencedRelation: "clients"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "demands_stage_id_fkey"
          columns: ["stage_id"]
          isOneToOne: false
          referencedRelation: "workflow_stages"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "demands_requester_contact_id_fkey"
          columns: ["requester_contact_id"]
          isOneToOne: false
          referencedRelation: "client_contacts"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "demands_created_by_fkey"
          columns: ["created_by"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "demands_assignee_user_id_fkey"
          columns: ["assignee_user_id"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "demands_reviewer_user_id_fkey"
          columns: ["reviewer_user_id"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        ];
      };
      expenses: {
        Row: {
        id: string,
        organization_id: string,
        description: string,
        supplier: string | null,
        amount: number,
        currency: string,
        status: expense_status,
        due_date: string | null,
        paid_at: string | null,
        client_id: string | null,
        demand_id: string | null,
        is_recurring: boolean,
        created_by: string | null,
        created_at: string,
        updated_at: string,
        deleted_at: string | null,

        };
        Insert: {
        id?: string,
        organization_id: string,
        description: string,
        supplier: string | null,
        amount: number,
        currency?: string,
        status?: expense_status,
        due_date: string | null,
        paid_at: string | null,
        client_id: string | null,
        demand_id: string | null,
        is_recurring?: boolean,
        created_by: string | null,
        created_at?: string,
        updated_at?: string,
        deleted_at: string | null,

        };
        Update: {
        id?: string,
        organization_id?: string,
        description?: string,
        supplier?: string | null,
        amount?: number,
        currency?: string,
        status?: expense_status,
        due_date?: string | null,
        paid_at?: string | null,
        client_id?: string | null,
        demand_id?: string | null,
        is_recurring?: boolean,
        created_by?: string | null,
        created_at?: string,
        updated_at?: string,
        deleted_at?: string | null,

        };
        Relationships: [
        {
          foreignKeyName: "expenses_organization_id_fkey"
          columns: ["organization_id"]
          isOneToOne: false
          referencedRelation: "organizations"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "expenses_client_id_fkey"
          columns: ["client_id"]
          isOneToOne: false
          referencedRelation: "clients"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "expenses_demand_id_fkey"
          columns: ["demand_id"]
          isOneToOne: false
          referencedRelation: "demands"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "expenses_created_by_fkey"
          columns: ["created_by"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        ];
      };
      file_links: {
        Row: {
        id: string,
        file_id: string,
        entity_type: string,
        entity_id: string,
        storage_path: string,
        created_by: string | null,
        created_at: string,

        };
        Insert: {
        id?: string,
        file_id: string,
        entity_type: string,
        entity_id: string,
        storage_path: string,
        created_by: string | null,
        created_at?: string,

        };
        Update: {
        id?: string,
        file_id?: string,
        entity_type?: string,
        entity_id?: string,
        storage_path?: string,
        created_by?: string | null,
        created_at?: string,

        };
        Relationships: [
        {
          foreignKeyName: "file_links_file_id_fkey"
          columns: ["file_id"]
          isOneToOne: false
          referencedRelation: "files"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "file_links_created_by_fkey"
          columns: ["created_by"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        ];
      };
      files: {
        Row: {
        id: string,
        organization_id: string,
        client_id: string | null,
        bucket: string,
        path: string,
        storage_path: string,
        name: string,
        mime_type: string | null,
        size_bytes: number | null,
        kind: string | null,
        visibility: file_visibility,
        owner_user_id: string | null,
        uploaded_by: string | null,
        created_at: string,
        updated_at: string,
        deleted_at: string | null,

        };
        Insert: {
        id?: string,
        organization_id: string,
        client_id: string | null,
        bucket: string,
        path: string,
        storage_path: string,
        name: string,
        mime_type: string | null,
        size_bytes: number | null,
        kind: string | null,
        visibility?: file_visibility,
        owner_user_id: string | null,
        uploaded_by: string | null,
        created_at?: string,
        updated_at?: string,
        deleted_at: string | null,

        };
        Update: {
        id?: string,
        organization_id?: string,
        client_id?: string | null,
        bucket?: string,
        path?: string,
        storage_path?: string,
        name?: string,
        mime_type?: string | null,
        size_bytes?: number | null,
        kind?: string | null,
        visibility?: file_visibility,
        owner_user_id?: string | null,
        uploaded_by?: string | null,
        created_at?: string,
        updated_at?: string,
        deleted_at?: string | null,

        };
        Relationships: [
        {
          foreignKeyName: "files_organization_id_fkey"
          columns: ["organization_id"]
          isOneToOne: false
          referencedRelation: "organizations"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "files_client_id_fkey"
          columns: ["client_id"]
          isOneToOne: false
          referencedRelation: "clients"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "files_owner_user_id_fkey"
          columns: ["owner_user_id"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "files_uploaded_by_fkey"
          columns: ["uploaded_by"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        ];
      };
      invoice_items: {
        Row: {
        id: string,
        invoice_id: string,
        description: string,
        quantity: number,
        unit_price: number,
        total: number,
        demand_id: string | null,
        position: number,
        created_at: string,

        };
        Insert: {
        id?: string,
        invoice_id: string,
        description: string,
        quantity?: number,
        unit_price?: number,
        total?: number,
        demand_id: string | null,
        position?: number,
        created_at?: string,

        };
        Update: {
        id?: string,
        invoice_id?: string,
        description?: string,
        quantity?: number,
        unit_price?: number,
        total?: number,
        demand_id?: string | null,
        position?: number,
        created_at?: string,

        };
        Relationships: [
        {
          foreignKeyName: "invoice_items_invoice_id_fkey"
          columns: ["invoice_id"]
          isOneToOne: false
          referencedRelation: "invoices"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "invoice_items_demand_id_fkey"
          columns: ["demand_id"]
          isOneToOne: false
          referencedRelation: "demands"
          referencedColumns: ["id"]
        },
        ];
      };
      invoices: {
        Row: {
        id: string,
        organization_id: string,
        client_id: string,
        contract_id: string | null,
        number: string,
        source: invoice_source,
        status: invoice_status,
        issue_date: string | null,
        due_date: string | null,
        subtotal: number,
        discount: number,
        total: number,
        amount_paid: number,
        notes: string | null,
        cycle_start: string | null,
        is_recurring: boolean,
        created_by: string | null,
        created_at: string,
        updated_at: string,
        deleted_at: string | null,

        };
        Insert: {
        id?: string,
        organization_id: string,
        client_id: string,
        contract_id: string | null,
        number: string,
        source?: invoice_source,
        status?: invoice_status,
        issue_date: string | null,
        due_date: string | null,
        subtotal?: number,
        discount?: number,
        total?: number,
        amount_paid?: number,
        notes: string | null,
        cycle_start: string | null,
        is_recurring?: boolean,
        created_by: string | null,
        created_at?: string,
        updated_at?: string,
        deleted_at: string | null,

        };
        Update: {
        id?: string,
        organization_id?: string,
        client_id?: string,
        contract_id?: string | null,
        number?: string,
        source?: invoice_source,
        status?: invoice_status,
        issue_date?: string | null,
        due_date?: string | null,
        subtotal?: number,
        discount?: number,
        total?: number,
        amount_paid?: number,
        notes?: string | null,
        cycle_start?: string | null,
        is_recurring?: boolean,
        created_by?: string | null,
        created_at?: string,
        updated_at?: string,
        deleted_at?: string | null,

        };
        Relationships: [
        {
          foreignKeyName: "invoices_organization_id_fkey"
          columns: ["organization_id"]
          isOneToOne: false
          referencedRelation: "organizations"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "invoices_client_id_fkey"
          columns: ["client_id"]
          isOneToOne: false
          referencedRelation: "clients"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "invoices_contract_id_fkey"
          columns: ["contract_id"]
          isOneToOne: false
          referencedRelation: "contracts"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "invoices_created_by_fkey"
          columns: ["created_by"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        ];
      };
      memberships: {
        Row: {
        id: string,
        user_id: string,
        organization_id: string,
        client_id: string | null,
        role: app_role,
        created_at: string,

        };
        Insert: {
        id?: string,
        user_id: string,
        organization_id: string,
        client_id: string | null,
        role: app_role,
        created_at?: string,

        };
        Update: {
        id?: string,
        user_id?: string,
        organization_id?: string,
        client_id?: string | null,
        role?: app_role,
        created_at?: string,

        };
        Relationships: [
        {
          foreignKeyName: "memberships_user_id_fkey"
          columns: ["user_id"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "memberships_organization_id_fkey"
          columns: ["organization_id"]
          isOneToOne: false
          referencedRelation: "organizations"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "memberships_client_id_fkey"
          columns: ["client_id"]
          isOneToOne: false
          referencedRelation: "clients"
          referencedColumns: ["id"]
        },
        ];
      };
      organizations: {
        Row: {
        id: string,
        name: string,
        slug: string,
        timezone: string,
        currency: string,
        logo_file_id: string | null,
        settings: Json,
        created_at: string,
        updated_at: string,

        };
        Insert: {
        id?: string,
        name: string,
        slug: string,
        timezone?: string,
        currency?: string,
        logo_file_id: string | null,
        settings?: Json,
        created_at?: string,
        updated_at?: string,

        };
        Update: {
        id?: string,
        name?: string,
        slug?: string,
        timezone?: string,
        currency?: string,
        logo_file_id?: string | null,
        settings?: Json,
        created_at?: string,
        updated_at?: string,

        };
        Relationships: [
        ];
      };
      permissions: {
        Row: {
        key: string,
        module: string,
        resource: string,
        action: string,
        label: string,
        description: string,
        created_at: string,

        };
        Insert: {
        key: string,
        module: string,
        resource: string,
        action: string,
        label: string,
        description: string,
        created_at?: string,

        };
        Update: {
        key?: string,
        module?: string,
        resource?: string,
        action?: string,
        label?: string,
        description?: string,
        created_at?: string,

        };
        Relationships: [
        ];
      };
      role_permissions: {
        Row: {
        role: app_role,
        permission_key: string,
        allowed: boolean,
        created_at: string,

        };
        Insert: {
        role: app_role,
        permission_key: string,
        allowed?: boolean,
        created_at?: string,

        };
        Update: {
        role?: app_role,
        permission_key?: string,
        allowed?: boolean,
        created_at?: string,

        };
        Relationships: [
        {
          foreignKeyName: "role_permissions_permission_key_fkey"
          columns: ["permission_key"]
          isOneToOne: false
          referencedRelation: "permissions"
          referencedColumns: ["key"]
        },
        ];
      };
      settings: {
        Row: {
        id: string,
        organization_id: string,
        key: string,
        value: Json,
        description: string | null,
        updated_by: string | null,
        created_at: string,
        updated_at: string,

        };
        Insert: {
        id?: string,
        organization_id: string,
        key: string,
        value: Json,
        description: string | null,
        updated_by: string | null,
        created_at?: string,
        updated_at?: string,

        };
        Update: {
        id?: string,
        organization_id?: string,
        key?: string,
        value?: Json,
        description?: string | null,
        updated_by?: string | null,
        created_at?: string,
        updated_at?: string,

        };
        Relationships: [
        {
          foreignKeyName: "settings_organization_id_fkey"
          columns: ["organization_id"]
          isOneToOne: false
          referencedRelation: "organizations"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "settings_updated_by_fkey"
          columns: ["updated_by"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        ];
      };
      user_permission_overrides: {
        Row: {
        id: string,
        user_id: string,
        permission_key: string,
        allowed: boolean,
        granted_by: string,
        granted_at: string,
        expires_at: string | null,
        reason: string | null,

        };
        Insert: {
        id?: string,
        user_id: string,
        permission_key: string,
        allowed: boolean,
        granted_by: string,
        granted_at?: string,
        expires_at: string | null,
        reason: string | null,

        };
        Update: {
        id?: string,
        user_id?: string,
        permission_key?: string,
        allowed?: boolean,
        granted_by?: string,
        granted_at?: string,
        expires_at?: string | null,
        reason?: string | null,

        };
        Relationships: [
        {
          foreignKeyName: "user_permission_overrides_user_id_fkey"
          columns: ["user_id"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "user_permission_overrides_permission_key_fkey"
          columns: ["permission_key"]
          isOneToOne: false
          referencedRelation: "permissions"
          referencedColumns: ["key"]
        },
        {
          foreignKeyName: "user_permission_overrides_granted_by_fkey"
          columns: ["granted_by"]
          isOneToOne: false
          referencedRelation: "app_users"
          referencedColumns: ["id"]
        },
        ];
      };
      workflow_stages: {
        Row: {
        id: string,
        organization_id: string,
        key: string,
        name: string,
        color: string,
        position: number,
        is_initial: boolean,
        is_terminal: boolean,
        requires_approval: boolean,
        blocks_client: boolean,
        can_release: boolean,
        default_sla_hours: number | null,
        is_active: boolean,
        created_at: string,
        updated_at: string,

        };
        Insert: {
        id?: string,
        organization_id: string,
        key: string,
        name: string,
        color?: string,
        position?: number,
        is_initial?: boolean,
        is_terminal?: boolean,
        requires_approval?: boolean,
        blocks_client?: boolean,
        can_release?: boolean,
        default_sla_hours: number | null,
        is_active?: boolean,
        created_at?: string,
        updated_at?: string,

        };
        Update: {
        id?: string,
        organization_id?: string,
        key?: string,
        name?: string,
        color?: string,
        position?: number,
        is_initial?: boolean,
        is_terminal?: boolean,
        requires_approval?: boolean,
        blocks_client?: boolean,
        can_release?: boolean,
        default_sla_hours?: number | null,
        is_active?: boolean,
        created_at?: string,
        updated_at?: string,

        };
        Relationships: [
        {
          foreignKeyName: "workflow_stages_organization_id_fkey"
          columns: ["organization_id"]
          isOneToOne: false
          referencedRelation: "organizations"
          referencedColumns: ["id"]
        },
        ];
      };
      workflow_transitions: {
        Row: {
        id: string,
        stage_id: string,
        to_stage_id: string,
        allowed_roles: string,
        requires_comment: boolean,
        requires_approval: boolean,
        position: number,
        created_at: string,

        };
        Insert: {
        id?: string,
        stage_id: string,
        to_stage_id: string,
        allowed_roles?: string,
        requires_comment?: boolean,
        requires_approval?: boolean,
        position?: number,
        created_at?: string,

        };
        Update: {
        id?: string,
        stage_id?: string,
        to_stage_id?: string,
        allowed_roles?: string,
        requires_comment?: boolean,
        requires_approval?: boolean,
        position?: number,
        created_at?: string,

        };
        Relationships: [
        {
          foreignKeyName: "workflow_transitions_stage_id_fkey"
          columns: ["stage_id"]
          isOneToOne: false
          referencedRelation: "workflow_stages"
          referencedColumns: ["id"]
        },
        {
          foreignKeyName: "workflow_transitions_to_stage_id_fkey"
          columns: ["to_stage_id"]
          isOneToOne: false
          referencedRelation: "workflow_stages"
          referencedColumns: ["id"]
        },
        ];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: {
      app_role: "owner" | "admin" | "editor" | "client"
      approval_entity: "demand" | "delivery" | "contract" | "invoice_item" | "onboarding_form"
      approval_status: "pending" | "approved" | "rejected" | "cancelled"
      billing_cycle: "monthly" | "quarterly" | "biannual" | "yearly" | "once"
      client_status: "prospect" | "active" | "onboarding" | "churned" | "inactive"
      comment_visibility: "internal" | "client"
      content_format: "reels" | "tiktok" | "instagram_post" | "story" | "youtube" | "carousel" | "copy" | "art"
      contract_status: "draft" | "sent" | "awaiting_signature" | "signed" | "active" | "suspended" | "cancelled" | "expired"
      contract_type: "retainer" | "project" | "licensing" | "media_buy"
      demand_priority: "baixa" | "media" | "alta" | "urgente"
      demand_source: "portal" | "interno" | "email" | "formulario"
      demand_type: "video" | "foto" | "post" | "carrossel" | "copy" | "arte" | "site" | "outro"
      expense_status: "rascunho" | "pendente" | "paga" | "vencida" | "cancelada"
      file_visibility: "internal" | "client"
      invoice_source: "contract_cycle" | "excess" | "project" | "manual"
      invoice_status: "rascunho" | "emitida" | "vencida" | "paga" | "parcial" | "cancelada"
      onboarding_status: "pending" | "sent" | "in_progress" | "submitted" | "approved"
      retention_action: "archive" | "purge" | "block"
      retention_legal_basis: "fiscal" | "legal" | "contractual" | "operational" | "lgpd" | "audit"
      task_status: "todo" | "doing" | "review" | "done" | "blocked"
      user_status: "active" | "invited" | "suspended"
    };
    CompositeTypes: Record<string, never>;
  };
};
