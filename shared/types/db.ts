// This file was auto-generated. Do not edit.

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      approval: {
        Row: {
          acted_at: string | null
          acted_by: string | null
          action: string
          approver_user_id: string
          id: string
          meaning: string | null
          mode: string
          note: string | null
          notified_at: string | null
          org_id: string
          revision_id: string
          signed_name: string | null
          stage: number
          stage_label: string
        }
        Insert: {
          acted_at?: string | null
          acted_by?: string | null
          action?: string
          approver_user_id: string
          id?: string
          meaning?: string | null
          mode?: string
          note?: string | null
          notified_at?: string | null
          org_id: string
          revision_id: string
          signed_name?: string | null
          stage: number
          stage_label?: string
        }
        Update: {
          acted_at?: string | null
          acted_by?: string | null
          action?: string
          approver_user_id?: string
          id?: string
          meaning?: string | null
          mode?: string
          note?: string | null
          notified_at?: string | null
          org_id?: string
          revision_id?: string
          signed_name?: string | null
          stage?: number
          stage_label?: string
        }
        Relationships: [
          {
            foreignKeyName: "approval_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "approval_revision_id_fkey"
            columns: ["revision_id"]
            isOneToOne: false
            referencedRelation: "revision"
            referencedColumns: ["id"]
          },
        ]
      }
      approval_workflow: {
        Row: {
          document_id: string | null
          graph: Json
          id: string
          name: string
          org_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          document_id?: string | null
          graph: Json
          id?: string
          name?: string
          org_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          document_id?: string | null
          graph?: Json
          id?: string
          name?: string
          org_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "approval_workflow_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "document"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "approval_workflow_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_conversation: {
        Row: {
          created_at: string
          history: Json
          id: string
          notes: Json
          org_id: string
          pinned: boolean
          title: string
          turns: Json
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          history?: Json
          id?: string
          notes?: Json
          org_id: string
          pinned?: boolean
          title?: string
          turns?: Json
          updated_at?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          history?: Json
          id?: string
          notes?: Json
          org_id?: string
          pinned?: boolean
          title?: string
          turns?: Json
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_conversation_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_feedback: {
        Row: {
          at: string
          comment: string | null
          conversation_id: string | null
          id: number
          org_id: string
          rating: number
          reason: string | null
          sources: string[]
          tools: string[]
          turn_id: string
          user_id: string
        }
        Insert: {
          at?: string
          comment?: string | null
          conversation_id?: string | null
          id?: never
          org_id: string
          rating: number
          reason?: string | null
          sources?: string[]
          tools?: string[]
          turn_id: string
          user_id?: string
        }
        Update: {
          at?: string
          comment?: string | null
          conversation_id?: string | null
          id?: never
          org_id?: string
          rating?: number
          reason?: string | null
          sources?: string[]
          tools?: string[]
          turn_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_feedback_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "assistant_conversation"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_feedback_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_usage: {
        Row: {
          at: string
          cache_read_tokens: number
          cache_write_tokens: number
          id: number
          input_tokens: number
          model: string
          org_id: string
          output_tokens: number
          purpose: string
          stop_reason: string | null
          user_id: string | null
        }
        Insert: {
          at?: string
          cache_read_tokens?: number
          cache_write_tokens?: number
          id?: never
          input_tokens?: number
          model: string
          org_id: string
          output_tokens?: number
          purpose?: string
          stop_reason?: string | null
          user_id?: string | null
        }
        Update: {
          at?: string
          cache_read_tokens?: number
          cache_write_tokens?: number
          id?: never
          input_tokens?: number
          model?: string
          org_id?: string
          output_tokens?: number
          purpose?: string
          stop_reason?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assistant_usage_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_event: {
        Row: {
          action: string
          actor_label: string
          actor_user_id: string | null
          at: string
          detail: Json
          id: number
          org_id: string
          target_id: string
          target_label: string
          target_type: string
        }
        Insert: {
          action: string
          actor_label?: string
          actor_user_id?: string | null
          at?: string
          detail?: Json
          id?: never
          org_id: string
          target_id?: string
          target_label?: string
          target_type?: string
        }
        Update: {
          action?: string
          actor_label?: string
          actor_user_id?: string | null
          at?: string
          detail?: Json
          id?: never
          org_id?: string
          target_id?: string
          target_label?: string
          target_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_event_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      change_set: {
        Row: {
          closed_at: string | null
          created_at: string
          created_by: string | null
          decision_id: string | null
          effective_on: string | null
          id: string
          org_id: string
          rationale: string
          ref: string
          status: string
          title: string
        }
        Insert: {
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          decision_id?: string | null
          effective_on?: string | null
          id?: string
          org_id: string
          rationale?: string
          ref: string
          status?: string
          title: string
        }
        Update: {
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          decision_id?: string | null
          effective_on?: string | null
          id?: string
          org_id?: string
          rationale?: string
          ref?: string
          status?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "change_set_decision_id_fkey"
            columns: ["decision_id"]
            isOneToOne: false
            referencedRelation: "decision"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "change_set_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      conversation: {
        Row: {
          channel: string
          content_deleted_at: string | null
          content_deleted_note: string | null
          created_at: string
          external_id: string | null
          external_url: string | null
          id: string
          org_id: string
          source: string
          started_at: string
          title: string
        }
        Insert: {
          channel?: string
          content_deleted_at?: string | null
          content_deleted_note?: string | null
          created_at?: string
          external_id?: string | null
          external_url?: string | null
          id?: string
          org_id: string
          source: string
          started_at?: string
          title?: string
        }
        Update: {
          channel?: string
          content_deleted_at?: string | null
          content_deleted_note?: string | null
          created_at?: string
          external_id?: string | null
          external_url?: string | null
          id?: string
          org_id?: string
          source?: string
          started_at?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      decision: {
        Row: {
          authority: string
          authority_reason: string
          change_type: string | null
          confidence: number
          confirmed_at: string | null
          confirmed_by: string | null
          conversation_id: string
          decided_by_name: string
          decided_by_title: string
          decided_by_user_id: string | null
          decided_message_id: string | null
          detail: string
          detected_at: string
          detected_by: string
          effective_on: string | null
          id: string
          impact: Json | null
          impact_at: string | null
          impacted_teams: string[]
          kind: string
          org_id: string
          ref: string
          scope_note: string
          status: string
          summary: string
          superseded_by: string | null
        }
        Insert: {
          authority?: string
          authority_reason?: string
          change_type?: string | null
          confidence: number
          confirmed_at?: string | null
          confirmed_by?: string | null
          conversation_id: string
          decided_by_name?: string
          decided_by_title?: string
          decided_by_user_id?: string | null
          decided_message_id?: string | null
          detail?: string
          detected_at?: string
          detected_by?: string
          effective_on?: string | null
          id?: string
          impact?: Json | null
          impact_at?: string | null
          impacted_teams?: string[]
          kind?: string
          org_id: string
          ref: string
          scope_note?: string
          status?: string
          summary: string
          superseded_by?: string | null
        }
        Update: {
          authority?: string
          authority_reason?: string
          change_type?: string | null
          confidence?: number
          confirmed_at?: string | null
          confirmed_by?: string | null
          conversation_id?: string
          decided_by_name?: string
          decided_by_title?: string
          decided_by_user_id?: string | null
          decided_message_id?: string | null
          detail?: string
          detected_at?: string
          detected_by?: string
          effective_on?: string | null
          id?: string
          impact?: Json | null
          impact_at?: string | null
          impacted_teams?: string[]
          kind?: string
          org_id?: string
          ref?: string
          scope_note?: string
          status?: string
          summary?: string
          superseded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "decision_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversation"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decision_decided_message_id_fkey"
            columns: ["decided_message_id"]
            isOneToOne: false
            referencedRelation: "message"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decision_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decision_superseded_by_fkey"
            columns: ["superseded_by"]
            isOneToOne: false
            referencedRelation: "decision"
            referencedColumns: ["id"]
          },
        ]
      }
      decision_authority: {
        Row: {
          org_id: string
          rules: Json
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          org_id: string
          rules?: Json
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          org_id?: string
          rules?: Json
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "decision_authority_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      decision_evidence: {
        Row: {
          decision_id: string
          message_id: string
          org_id: string
          role: string
        }
        Insert: {
          decision_id: string
          message_id: string
          org_id: string
          role?: string
        }
        Update: {
          decision_id?: string
          message_id?: string
          org_id?: string
          role?: string
        }
        Relationships: [
          {
            foreignKeyName: "decision_evidence_decision_id_fkey"
            columns: ["decision_id"]
            isOneToOne: false
            referencedRelation: "decision"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decision_evidence_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "message"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decision_evidence_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      department: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          id: string
          name: string
          next_number: number
          org_id: string
        }
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          next_number?: number
          org_id: string
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          next_number?: number
          org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "department_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      document: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          created_at: string
          created_by: string | null
          current_version: number
          department_id: string
          doc_type: string
          external_id: string | null
          external_url: string | null
          id: string
          last_synced_at: string | null
          next_review_on: string | null
          number: string
          org_id: string
          owner_user_id: string | null
          platform: string
          requires_acknowledgment: boolean
          retain_until: string | null
          review_interval_months: number
          review_notified_for: string | null
          status: string
          sync_mode: string
          sync_status: string
          title: string
          updated_at: string
        }
        Insert: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          current_version?: number
          department_id: string
          doc_type?: string
          external_id?: string | null
          external_url?: string | null
          id?: string
          last_synced_at?: string | null
          next_review_on?: string | null
          number: string
          org_id: string
          owner_user_id?: string | null
          platform?: string
          requires_acknowledgment?: boolean
          retain_until?: string | null
          review_interval_months?: number
          review_notified_for?: string | null
          status?: string
          sync_mode?: string
          sync_status?: string
          title: string
          updated_at?: string
        }
        Update: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          current_version?: number
          department_id?: string
          doc_type?: string
          external_id?: string | null
          external_url?: string | null
          id?: string
          last_synced_at?: string | null
          next_review_on?: string | null
          number?: string
          org_id?: string
          owner_user_id?: string | null
          platform?: string
          requires_acknowledgment?: boolean
          retain_until?: string | null
          review_interval_months?: number
          review_notified_for?: string | null
          status?: string
          sync_mode?: string
          sync_status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "department"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      document_acknowledgment: {
        Row: {
          acknowledged_at: string
          document_id: string
          id: string
          org_id: string
          signed_name: string
          user_id: string | null
          version: number
        }
        Insert: {
          acknowledged_at?: string
          document_id: string
          id?: string
          org_id: string
          signed_name: string
          user_id?: string | null
          version: number
        }
        Update: {
          acknowledged_at?: string
          document_id?: string
          id?: string
          org_id?: string
          signed_name?: string
          user_id?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "document_acknowledgment_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "document"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_acknowledgment_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      document_chunk: {
        Row: {
          content: string
          created_at: string
          document_id: string
          embedding: string
          id: string
          model: string
          ordinal: number
          org_id: string
          section_id: string
          source_md5: string
        }
        Insert: {
          content: string
          created_at?: string
          document_id: string
          embedding: string
          id?: string
          model: string
          ordinal: number
          org_id: string
          section_id: string
          source_md5: string
        }
        Update: {
          content?: string
          created_at?: string
          document_id?: string
          embedding?: string
          id?: string
          model?: string
          ordinal?: number
          org_id?: string
          section_id?: string
          source_md5?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_chunk_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "document"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_chunk_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_chunk_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "document_section"
            referencedColumns: ["id"]
          },
        ]
      }
      document_review: {
        Row: {
          document_id: string
          id: string
          next_review_on: string | null
          note: string | null
          org_id: string
          outcome: string
          reviewed_at: string
          reviewed_by: string | null
          signed_name: string
          version: number
        }
        Insert: {
          document_id: string
          id?: string
          next_review_on?: string | null
          note?: string | null
          org_id: string
          outcome: string
          reviewed_at?: string
          reviewed_by?: string | null
          signed_name: string
          version: number
        }
        Update: {
          document_id?: string
          id?: string
          next_review_on?: string | null
          note?: string | null
          org_id?: string
          outcome?: string
          reviewed_at?: string
          reviewed_by?: string | null
          signed_name?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "document_review_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "document"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_review_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      document_section: {
        Row: {
          body: string
          depth: number
          document_id: string
          embedding: string | null
          external_anchor: string | null
          fts: unknown
          heading: string
          id: string
          indexed_md5: string | null
          last_revision_id: string | null
          number: string
          ordinal: number
          org_id: string
          updated_at: string
        }
        Insert: {
          body?: string
          depth?: number
          document_id: string
          embedding?: string | null
          external_anchor?: string | null
          fts?: unknown
          heading: string
          id?: string
          indexed_md5?: string | null
          last_revision_id?: string | null
          number?: string
          ordinal: number
          org_id: string
          updated_at?: string
        }
        Update: {
          body?: string
          depth?: number
          document_id?: string
          embedding?: string | null
          external_anchor?: string | null
          fts?: unknown
          heading?: string
          id?: string
          indexed_md5?: string | null
          last_revision_id?: string | null
          number?: string
          ordinal?: number
          org_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_section_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "document"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_section_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_section_revision_fk"
            columns: ["last_revision_id"]
            isOneToOne: false
            referencedRelation: "revision"
            referencedColumns: ["id"]
          },
        ]
      }
      document_version: {
        Row: {
          created_at: string
          created_by: string | null
          document_id: string
          effective_on: string
          id: string
          label: string
          markdown: string
          org_id: string
          revision_id: string | null
          summary: string
          version: number
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          document_id: string
          effective_on: string
          id?: string
          label: string
          markdown: string
          org_id: string
          revision_id?: string | null
          summary?: string
          version: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          document_id?: string
          effective_on?: string
          id?: string
          label?: string
          markdown?: string
          org_id?: string
          revision_id?: string | null
          summary?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "document_version_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "document"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_version_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_version_revision_fk"
            columns: ["revision_id"]
            isOneToOne: false
            referencedRelation: "revision"
            referencedColumns: ["id"]
          },
        ]
      }
      external_identity: {
        Row: {
          display_name: string
          email: string | null
          external_id: string
          org_id: string
          provider: string
          title: string
          updated_at: string
          user_id: string | null
        }
        Insert: {
          display_name?: string
          email?: string | null
          external_id: string
          org_id: string
          provider: string
          title?: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          display_name?: string
          email?: string | null
          external_id?: string
          org_id?: string
          provider?: string
          title?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "external_identity_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      former_member: {
        Row: {
          left_at: string
          name: string
          org_id: string
          user_id: string
        }
        Insert: {
          left_at?: string
          name: string
          org_id: string
          user_id: string
        }
        Update: {
          left_at?: string
          name?: string
          org_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "former_member_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      integration: {
        Row: {
          account_label: string
          connected_at: string
          connected_by: string | null
          external_account_id: string | null
          id: string
          last_error: string | null
          last_synced_at: string | null
          org_id: string
          provider: string
          status: string
        }
        Insert: {
          account_label?: string
          connected_at?: string
          connected_by?: string | null
          external_account_id?: string | null
          id?: string
          last_error?: string | null
          last_synced_at?: string | null
          org_id: string
          provider: string
          status?: string
        }
        Update: {
          account_label?: string
          connected_at?: string
          connected_by?: string | null
          external_account_id?: string | null
          id?: string
          last_error?: string | null
          last_synced_at?: string | null
          org_id?: string
          provider?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "integration_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      integration_credential: {
        Row: {
          access_token: string | null
          expires_at: string | null
          extra: Json
          integration_id: string
          org_id: string
          refresh_token: string | null
          scopes: string[]
          updated_at: string
        }
        Insert: {
          access_token?: string | null
          expires_at?: string | null
          extra?: Json
          integration_id: string
          org_id: string
          refresh_token?: string | null
          scopes?: string[]
          updated_at?: string
        }
        Update: {
          access_token?: string | null
          expires_at?: string | null
          extra?: Json
          integration_id?: string
          org_id?: string
          refresh_token?: string | null
          scopes?: string[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "integration_credential_integration_id_fkey"
            columns: ["integration_id"]
            isOneToOne: true
            referencedRelation: "integration"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "integration_credential_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      invitation: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          created_at: string
          email: string
          expires_at: string
          id: string
          invited_by: string | null
          org_id: string
          role: string
          status: string
          token: string
        }
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          org_id: string
          role?: string
          status?: string
          token?: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          org_id?: string
          role?: string
          status?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "invitation_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      job: {
        Row: {
          attempts: number
          created_at: string
          id: number
          idempotency_key: string | null
          kind: string
          last_error: string | null
          locked_at: string | null
          org_id: string | null
          payload: Json
          run_after: string
          status: string
        }
        Insert: {
          attempts?: number
          created_at?: string
          id?: never
          idempotency_key?: string | null
          kind: string
          last_error?: string | null
          locked_at?: string | null
          org_id?: string | null
          payload?: Json
          run_after?: string
          status?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          id?: never
          idempotency_key?: string | null
          kind?: string
          last_error?: string | null
          locked_at?: string | null
          org_id?: string | null
          payload?: Json
          run_after?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      meeting: {
        Row: {
          attendee_emails: string[]
          consent_attested_at: string | null
          conversation_id: string | null
          created_at: string
          ended_at: string | null
          external_id: string | null
          id: string
          media_deleted_at: string | null
          org_id: string
          platform: string
          provider: string | null
          recap_sent_at: string | null
          requested_by: string | null
          send_recap: boolean
          started_at: string | null
          status: string
          status_detail: string | null
          title: string
          transcript_deleted_at: string | null
          url: string | null
        }
        Insert: {
          attendee_emails?: string[]
          consent_attested_at?: string | null
          conversation_id?: string | null
          created_at?: string
          ended_at?: string | null
          external_id?: string | null
          id?: string
          media_deleted_at?: string | null
          org_id: string
          platform?: string
          provider?: string | null
          recap_sent_at?: string | null
          requested_by?: string | null
          send_recap?: boolean
          started_at?: string | null
          status?: string
          status_detail?: string | null
          title?: string
          transcript_deleted_at?: string | null
          url?: string | null
        }
        Update: {
          attendee_emails?: string[]
          consent_attested_at?: string | null
          conversation_id?: string | null
          created_at?: string
          ended_at?: string | null
          external_id?: string | null
          id?: string
          media_deleted_at?: string | null
          org_id?: string
          platform?: string
          provider?: string | null
          recap_sent_at?: string | null
          requested_by?: string | null
          send_recap?: boolean
          started_at?: string | null
          status?: string
          status_detail?: string | null
          title?: string
          transcript_deleted_at?: string | null
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "meeting_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversation"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meeting_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      message: {
        Row: {
          author_external_id: string | null
          author_name: string
          author_title: string
          author_user_id: string | null
          body: string
          conversation_id: string
          expires_at: string | null
          external_id: string | null
          fts: unknown
          id: string
          org_id: string
          sent_at: string
        }
        Insert: {
          author_external_id?: string | null
          author_name: string
          author_title?: string
          author_user_id?: string | null
          body: string
          conversation_id: string
          expires_at?: string | null
          external_id?: string | null
          fts?: unknown
          id?: string
          org_id: string
          sent_at: string
        }
        Update: {
          author_external_id?: string | null
          author_name?: string
          author_title?: string
          author_user_id?: string | null
          body?: string
          conversation_id?: string
          expires_at?: string | null
          external_id?: string | null
          fts?: unknown
          id?: string
          org_id?: string
          sent_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversation"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      message_embedding: {
        Row: {
          conversation_id: string
          created_at: string
          embedding: string
          message_id: string
          model: string
          org_id: string
          source_md5: string
        }
        Insert: {
          conversation_id: string
          created_at?: string
          embedding: string
          message_id: string
          model: string
          org_id: string
          source_md5: string
        }
        Update: {
          conversation_id?: string
          created_at?: string
          embedding?: string
          message_id?: string
          model?: string
          org_id?: string
          source_md5?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_embedding_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversation"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_embedding_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: true
            referencedRelation: "message"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_embedding_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      monitored_channel: {
        Row: {
          created_at: string
          enabled: boolean
          external_id: string
          id: string
          integration_id: string | null
          name: string
          org_id: string
          provider: string
        }
        Insert: {
          created_at?: string
          enabled?: boolean
          external_id: string
          id?: string
          integration_id?: string | null
          name: string
          org_id: string
          provider: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          external_id?: string
          id?: string
          integration_id?: string | null
          name?: string
          org_id?: string
          provider?: string
        }
        Relationships: [
          {
            foreignKeyName: "monitored_channel_integration_id_fkey"
            columns: ["integration_id"]
            isOneToOne: false
            referencedRelation: "integration"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "monitored_channel_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      notification: {
        Row: {
          actor_label: string
          actor_user_id: string | null
          created_at: string
          dedupe_key: string
          detail: Json
          emailed_at: string | null
          event: string
          id: string
          kind: string
          link: string
          org_id: string
          read_at: string | null
          ref: string
          subject_id: string
          subject_type: string
          title: string
          user_id: string
        }
        Insert: {
          actor_label?: string
          actor_user_id?: string | null
          created_at?: string
          dedupe_key: string
          detail?: Json
          emailed_at?: string | null
          event?: string
          id?: string
          kind: string
          link: string
          org_id: string
          read_at?: string | null
          ref?: string
          subject_id: string
          subject_type: string
          title: string
          user_id: string
        }
        Update: {
          actor_label?: string
          actor_user_id?: string | null
          created_at?: string
          dedupe_key?: string
          detail?: Json
          emailed_at?: string | null
          event?: string
          id?: string
          kind?: string
          link?: string
          org_id?: string
          read_at?: string | null
          ref?: string
          subject_id?: string
          subject_type?: string
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_email_key: {
        Row: {
          org_id: string
          token: string
          user_id: string
        }
        Insert: {
          org_id: string
          token?: string
          user_id: string
        }
        Update: {
          org_id?: string
          token?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_email_key_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_setting: {
        Row: {
          email: boolean
          kind: string
          org_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          email?: boolean
          kind: string
          org_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          email?: boolean
          kind?: string
          org_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_setting_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      org_member: {
        Row: {
          display_name: string
          email: string
          joined_at: string
          org_id: string
          role: string
          team: string
          title: string
          user_id: string
        }
        Insert: {
          display_name?: string
          email?: string
          joined_at?: string
          org_id: string
          role: string
          team?: string
          title?: string
          user_id: string
        }
        Update: {
          display_name?: string
          email?: string
          joined_at?: string
          org_id?: string
          role?: string
          team?: string
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_member_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      organization: {
        Row: {
          created_at: string
          created_by: string | null
          default_review_months: number
          demo_copy: boolean
          demo_expires_at: string | null
          document_retention_years: number
          draft_threshold: number
          handles_phi: boolean
          id: string
          meeting_retention_days: number | null
          members_locked: boolean
          name: string
          reminded_on: string | null
          reminder_days: number
          sample_before: string | null
          time_zone: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          default_review_months?: number
          demo_copy?: boolean
          demo_expires_at?: string | null
          document_retention_years?: number
          draft_threshold?: number
          handles_phi?: boolean
          id?: string
          meeting_retention_days?: number | null
          members_locked?: boolean
          name: string
          reminded_on?: string | null
          reminder_days?: number
          sample_before?: string | null
          time_zone?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          default_review_months?: number
          demo_copy?: boolean
          demo_expires_at?: string | null
          document_retention_years?: number
          draft_threshold?: number
          handles_phi?: boolean
          id?: string
          meeting_retention_days?: number | null
          members_locked?: boolean
          name?: string
          reminded_on?: string | null
          reminder_days?: number
          sample_before?: string | null
          time_zone?: string
        }
        Relationships: []
      }
      revision: {
        Row: {
          after: string
          base_version: number
          before: string
          change_set_id: string | null
          change_type: string | null
          created_at: string
          decision_id: string | null
          document_id: string
          effective_on: string | null
          id: string
          kind: string
          org_id: string
          proposed_by: string | null
          published_at: string | null
          published_version: number | null
          rationale: string
          ref: string
          section_id: string | null
          sections: Json | null
          self_approval: boolean
          status: string
          title: string
          workflow_id: string | null
        }
        Insert: {
          after: string
          base_version: number
          before: string
          change_set_id?: string | null
          change_type?: string | null
          created_at?: string
          decision_id?: string | null
          document_id: string
          effective_on?: string | null
          id?: string
          kind?: string
          org_id: string
          proposed_by?: string | null
          published_at?: string | null
          published_version?: number | null
          rationale?: string
          ref: string
          section_id?: string | null
          sections?: Json | null
          self_approval?: boolean
          status?: string
          title: string
          workflow_id?: string | null
        }
        Update: {
          after?: string
          base_version?: number
          before?: string
          change_set_id?: string | null
          change_type?: string | null
          created_at?: string
          decision_id?: string | null
          document_id?: string
          effective_on?: string | null
          id?: string
          kind?: string
          org_id?: string
          proposed_by?: string | null
          published_at?: string | null
          published_version?: number | null
          rationale?: string
          ref?: string
          section_id?: string | null
          sections?: Json | null
          self_approval?: boolean
          status?: string
          title?: string
          workflow_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "revision_change_set_id_fkey"
            columns: ["change_set_id"]
            isOneToOne: false
            referencedRelation: "change_set"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "revision_decision_id_fkey"
            columns: ["decision_id"]
            isOneToOne: false
            referencedRelation: "decision"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "revision_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "document"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "revision_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "revision_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "document_section"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "revision_workflow_id_fkey"
            columns: ["workflow_id"]
            isOneToOne: false
            referencedRelation: "approval_workflow"
            referencedColumns: ["id"]
          },
        ]
      }
      training: {
        Row: {
          archived_at: string | null
          certificate: boolean
          certificate_checkable: boolean
          created_at: string
          created_by: string | null
          description: string
          due_days: number | null
          id: string
          in_order: boolean
          org_id: string
          owner_user_id: string | null
          published_at: string | null
          status: string
          title: string
          updated_at: string
        }
        Insert: {
          archived_at?: string | null
          certificate?: boolean
          certificate_checkable?: boolean
          created_at?: string
          created_by?: string | null
          description?: string
          due_days?: number | null
          id?: string
          in_order?: boolean
          org_id: string
          owner_user_id?: string | null
          published_at?: string | null
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          archived_at?: string | null
          certificate?: boolean
          certificate_checkable?: boolean
          created_at?: string
          created_by?: string | null
          description?: string
          due_days?: number | null
          id?: string
          in_order?: boolean
          org_id?: string
          owner_user_id?: string | null
          published_at?: string | null
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "training_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      training_audience: {
        Row: {
          created_at: string
          created_by: string | null
          department_id: string | null
          id: string
          kind: string
          org_id: string
          required: boolean
          role: string | null
          training_id: string
          user_id: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          department_id?: string | null
          id?: string
          kind: string
          org_id: string
          required?: boolean
          role?: string | null
          training_id: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          department_id?: string | null
          id?: string
          kind?: string
          org_id?: string
          required?: boolean
          role?: string | null
          training_id?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "training_audience_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "department"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_audience_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_audience_org_id_user_id_fkey"
            columns: ["org_id", "user_id"]
            isOneToOne: false
            referencedRelation: "org_member"
            referencedColumns: ["org_id", "user_id"]
          },
          {
            foreignKeyName: "training_audience_training_id_fkey"
            columns: ["training_id"]
            isOneToOne: false
            referencedRelation: "training"
            referencedColumns: ["id"]
          },
        ]
      }
      training_certificate: {
        Row: {
          completed_at: string
          id: string
          issued_at: string
          number: string
          org_id: string
          org_name: string
          person_name: string
          training_id: string
          training_title: string
          user_id: string
        }
        Insert: {
          completed_at: string
          id?: string
          issued_at?: string
          number: string
          org_id: string
          org_name: string
          person_name: string
          training_id: string
          training_title: string
          user_id: string
        }
        Update: {
          completed_at?: string
          id?: string
          issued_at?: string
          number?: string
          org_id?: string
          org_name?: string
          person_name?: string
          training_id?: string
          training_title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "training_certificate_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_certificate_training_id_fkey"
            columns: ["training_id"]
            isOneToOne: false
            referencedRelation: "training"
            referencedColumns: ["id"]
          },
        ]
      }
      training_enrollment: {
        Row: {
          assigned_at: string
          id: string
          org_id: string
          required: boolean
          training_id: string
          user_id: string
        }
        Insert: {
          assigned_at?: string
          id?: string
          org_id: string
          required?: boolean
          training_id: string
          user_id: string
        }
        Update: {
          assigned_at?: string
          id?: string
          org_id?: string
          required?: boolean
          training_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "training_enrollment_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_enrollment_training_id_fkey"
            columns: ["training_id"]
            isOneToOne: false
            referencedRelation: "training"
            referencedColumns: ["id"]
          },
        ]
      }
      training_question: {
        Row: {
          drafted: boolean
          explanation: string
          id: string
          kind: string
          options: Json
          org_id: string
          position: number
          prompt: string
          quiz_id: string
          section_id: string | null
        }
        Insert: {
          drafted?: boolean
          explanation?: string
          id: string
          kind: string
          options?: Json
          org_id: string
          position: number
          prompt?: string
          quiz_id: string
          section_id?: string | null
        }
        Update: {
          drafted?: boolean
          explanation?: string
          id?: string
          kind?: string
          options?: Json
          org_id?: string
          position?: number
          prompt?: string
          quiz_id?: string
          section_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "training_question_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_question_quiz_id_fkey"
            columns: ["quiz_id"]
            isOneToOne: false
            referencedRelation: "training_quiz"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_question_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "document_section"
            referencedColumns: ["id"]
          },
        ]
      }
      training_quiz: {
        Row: {
          created_at: string
          created_by: string | null
          document_id: string
          draw_count: number | null
          id: string
          max_attempts: number | null
          org_id: string
          pass_mark: number
          published_at: string | null
          question_count: number
          ready_count: number
          show_answers: boolean
          shuffle: boolean
          status: string
          training_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          document_id: string
          draw_count?: number | null
          id?: string
          max_attempts?: number | null
          org_id: string
          pass_mark?: number
          published_at?: string | null
          question_count?: number
          ready_count?: number
          show_answers?: boolean
          shuffle?: boolean
          status?: string
          training_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          document_id?: string
          draw_count?: number | null
          id?: string
          max_attempts?: number | null
          org_id?: string
          pass_mark?: number
          published_at?: string | null
          question_count?: number
          ready_count?: number
          show_answers?: boolean
          shuffle?: boolean
          status?: string
          training_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "training_quiz_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "document"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_quiz_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_quiz_training_id_fkey"
            columns: ["training_id"]
            isOneToOne: false
            referencedRelation: "training"
            referencedColumns: ["id"]
          },
        ]
      }
      training_quiz_allowance: {
        Row: {
          attempts: number
          granted_at: string
          granted_by: string | null
          id: string
          org_id: string
          quiz_id: string
          user_id: string
        }
        Insert: {
          attempts: number
          granted_at?: string
          granted_by?: string | null
          id?: string
          org_id: string
          quiz_id: string
          user_id: string
        }
        Update: {
          attempts?: number
          granted_at?: string
          granted_by?: string | null
          id?: string
          org_id?: string
          quiz_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "training_quiz_allowance_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_quiz_allowance_quiz_id_fkey"
            columns: ["quiz_id"]
            isOneToOne: false
            referencedRelation: "training_quiz"
            referencedColumns: ["id"]
          },
        ]
      }
      training_quiz_attempt: {
        Row: {
          document_id: string
          document_version: number
          id: string
          org_id: string
          passed: boolean | null
          quiz_id: string
          score: number | null
          started_at: string
          submitted_at: string | null
          training_id: string
          user_id: string
        }
        Insert: {
          document_id: string
          document_version: number
          id?: string
          org_id: string
          passed?: boolean | null
          quiz_id: string
          score?: number | null
          started_at?: string
          submitted_at?: string | null
          training_id: string
          user_id: string
        }
        Update: {
          document_id?: string
          document_version?: number
          id?: string
          org_id?: string
          passed?: boolean | null
          quiz_id?: string
          score?: number | null
          started_at?: string
          submitted_at?: string | null
          training_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "training_quiz_attempt_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "document"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_quiz_attempt_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_quiz_attempt_quiz_id_fkey"
            columns: ["quiz_id"]
            isOneToOne: false
            referencedRelation: "training_quiz"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_quiz_attempt_training_id_fkey"
            columns: ["training_id"]
            isOneToOne: false
            referencedRelation: "training"
            referencedColumns: ["id"]
          },
        ]
      }
      training_quiz_sheet: {
        Row: {
          answers: Json | null
          attempt_id: string
          org_id: string
          questions: Json
        }
        Insert: {
          answers?: Json | null
          attempt_id: string
          org_id: string
          questions: Json
        }
        Update: {
          answers?: Json | null
          attempt_id?: string
          org_id?: string
          questions?: Json
        }
        Relationships: [
          {
            foreignKeyName: "training_quiz_sheet_attempt_id_fkey"
            columns: ["attempt_id"]
            isOneToOne: true
            referencedRelation: "training_quiz_attempt"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_quiz_sheet_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
        ]
      }
      training_step: {
        Row: {
          document_id: string
          id: string
          org_id: string
          position: number
          training_id: string
        }
        Insert: {
          document_id: string
          id?: string
          org_id: string
          position: number
          training_id: string
        }
        Update: {
          document_id?: string
          id?: string
          org_id?: string
          position?: number
          training_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "training_step_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "document"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_step_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organization"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_step_training_id_fkey"
            columns: ["training_id"]
            isOneToOne: false
            referencedRelation: "training"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_event: {
        Row: {
          event_id: string
          id: number
          payload: Json
          provider: string
          received_at: string
        }
        Insert: {
          event_id: string
          id?: never
          payload: Json
          provider: string
          received_at?: string
        }
        Update: {
          event_id?: string
          id?: never
          payload?: Json
          provider?: string
          received_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_invitation: { Args: { invite_token: string }; Returns: string }
      act_on_revision: {
        Args: { p_action: string; p_note?: string; p_revision: string }
        Returns: string
      }
      claim_jobs: {
        Args: { p_kinds: string[]; p_limit?: number; p_org?: string }
        Returns: {
          attempts: number
          created_at: string
          id: number
          idempotency_key: string | null
          kind: string
          last_error: string | null
          locked_at: string | null
          org_id: string | null
          payload: Json
          run_after: string
          status: string
        }[]
        SetofOptions: {
          from: "*"
          to: "job"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      clear_old_notifications: { Args: never; Returns: number }
      copy_demo_workspace: {
        Args: {
          p_expires_at: string
          p_owner: string
          p_owner_email: string
          p_source: string
        }
        Returns: string
      }
      create_organization: { Args: { org_name: string }; Returns: string }
      delete_provider_messages: {
        Args: {
          p_label: string
          p_note: string
          p_org: string
          p_reason: string
          p_source: string
        }
        Returns: number
      }
      email_unsubscribe: {
        Args: { p_kind: string; p_token: string }
        Returns: string
      }
      email_unsubscribe_preview: {
        Args: { p_kind: string; p_token: string }
        Returns: {
          email: boolean
          org_name: string
        }[]
      }
      invitation_preview: {
        Args: { invite_token: string }
        Returns: {
          email: string
          expired: boolean
          invited_by_name: string
          org_name: string
          role: string
          status: string
        }[]
      }
      message_source_md5: {
        Args: { author_name: string; body: string }
        Returns: string
      }
      my_trainings: { Args: { p_org: string }; Returns: Json }
      notify_decision_review: {
        Args: { p_decision: string; p_people: string[] }
        Returns: undefined
      }
      notify_reviews_due: { Args: { p_org?: string }; Returns: number }
      purge_expired_transcripts: { Args: never; Returns: number }
      put_message_embeddings: {
        Args: { p_model: string; p_rows: Json }
        Returns: number
      }
      remind_training: {
        Args: { p_note?: string; p_training: string; p_users: string[] }
        Returns: number
      }
      rename_department: {
        Args: { p_department: string; p_name: string }
        Returns: Json
      }
      replace_section_chunks: {
        Args: {
          p_chunks: Json
          p_md5: string
          p_model: string
          p_section: string
        }
        Returns: boolean
      }
      search_messages: {
        Args: {
          p_embedding: string
          p_limit?: number
          p_org: string
          p_query: string
        }
        Returns: {
          author_name: string
          body: string
          channel: string
          conversation_id: string
          external_url: string
          lexical_rank: number
          meeting_id: string
          message_id: string
          score: number
          semantic_rank: number
          sent_at: string
          source: string
          title: string
        }[]
      }
      search_sections: {
        Args: {
          p_embedding: string
          p_limit?: number
          p_org: string
          p_query: string
        }
        Returns: {
          body: string
          document_id: string
          document_number: string
          document_status: string
          document_title: string
          heading: string
          lexical_rank: number
          number: string
          passage: string
          score: number
          section_id: string
          semantic_rank: number
        }[]
      }
      send_reminders: {
        Args: { p_at?: string; p_force?: boolean; p_org?: string }
        Returns: number
      }
      stale_messages: {
        Args: { p_limit: number; p_org: string }
        Returns: {
          author_name: string
          body: string
          channel: string
          message_id: string
          source: string
          source_md5: string
        }[]
      }
      stale_sections: {
        Args: { p_limit: number; p_org: string }
        Returns: {
          body: string
          document_id: string
          document_number: string
          document_title: string
          heading: string
          number: string
          section_id: string
          source_md5: string
        }[]
      }
      training_matrix: { Args: { p_org: string }; Returns: Json }
      training_page: { Args: { p_training: string }; Returns: Json }
      training_person: {
        Args: { p_org: string; p_user: string }
        Returns: Json
      }
      verify_certificate: { Args: { p_number: string }; Returns: Json }
      workspace_trainings: { Args: { p_org: string }; Returns: Json }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalAmplify">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
