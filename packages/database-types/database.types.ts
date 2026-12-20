export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.15";
  };
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: {
        Args: {
          extensions?: Json;
          operationName?: string;
          query?: string;
          variables?: Json;
        };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      ai_approvals: {
        Row: {
          arguments: Json;
          arguments_hash: string;
          created_at: string;
          decided_at: string | null;
          expires_at: string;
          id: string;
          item_key: string;
          organization_id: string;
          status: Database["public"]["Enums"]["ai_approval_status"];
          thread_id: string;
          tool_call_id: string;
          tool_name: string;
          user_id: string;
        };
        Insert: {
          arguments: Json;
          arguments_hash: string;
          created_at?: string;
          decided_at?: string | null;
          expires_at: string;
          id?: string;
          item_key: string;
          organization_id: string;
          status?: Database["public"]["Enums"]["ai_approval_status"];
          thread_id: string;
          tool_call_id: string;
          tool_name: string;
          user_id: string;
        };
        Update: {
          arguments?: Json;
          arguments_hash?: string;
          created_at?: string;
          decided_at?: string | null;
          expires_at?: string;
          id?: string;
          item_key?: string;
          organization_id?: string;
          status?: Database["public"]["Enums"]["ai_approval_status"];
          thread_id?: string;
          tool_call_id?: string;
          tool_name?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ai_approvals_thread_id_item_key_fkey";
            columns: ["thread_id", "item_key"];
            isOneToOne: true;
            referencedRelation: "ai_thread_items";
            referencedColumns: ["thread_id", "idempotency_key"];
          },
          {
            foreignKeyName: "ai_approvals_thread_id_organization_id_fkey";
            columns: ["thread_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "ai_threads";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      ai_drafts: {
        Row: {
          created_at: string;
          id: string;
          item_key: string;
          object_id: string;
          object_type: string;
          object_version: number;
          organization_id: string;
          thread_id: string | null;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          item_key: string;
          object_id: string;
          object_type: string;
          object_version: number;
          organization_id: string;
          thread_id?: string | null;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          item_key?: string;
          object_id?: string;
          object_type?: string;
          object_version?: number;
          organization_id?: string;
          thread_id?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ai_drafts_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ai_drafts_thread_id_fkey";
            columns: ["thread_id"];
            isOneToOne: false;
            referencedRelation: "ai_threads";
            referencedColumns: ["id"];
          },
        ];
      };
      ai_memories: {
        Row: {
          content: string;
          document: Database["public"]["Enums"]["ai_memory_document"];
          id: string;
          organization_id: string;
          updated_at: string;
          user_id: string | null;
          version: number;
        };
        Insert: {
          content?: string;
          document: Database["public"]["Enums"]["ai_memory_document"];
          id?: string;
          organization_id: string;
          updated_at?: string;
          user_id?: string | null;
          version?: number;
        };
        Update: {
          content?: string;
          document?: Database["public"]["Enums"]["ai_memory_document"];
          id?: string;
          organization_id?: string;
          updated_at?: string;
          user_id?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "ai_memories_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ai_memories_user_id_organization_id_fkey";
            columns: ["user_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "organization_members";
            referencedColumns: ["user_id", "organization_id"];
          },
        ];
      };
      ai_memory_proposals: {
        Row: {
          call_key: string;
          change: Json;
          created_at: string;
          document: Database["public"]["Enums"]["ai_memory_document"];
          expires_at: string;
          id: string;
          organization_id: string;
          proposed_by: string;
          thread_id: string;
        };
        Insert: {
          call_key: string;
          change: Json;
          created_at?: string;
          document: Database["public"]["Enums"]["ai_memory_document"];
          expires_at?: string;
          id?: string;
          organization_id: string;
          proposed_by: string;
          thread_id: string;
        };
        Update: {
          call_key?: string;
          change?: Json;
          created_at?: string;
          document?: Database["public"]["Enums"]["ai_memory_document"];
          expires_at?: string;
          id?: string;
          organization_id?: string;
          proposed_by?: string;
          thread_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ai_memory_proposals_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ai_memory_proposals_proposed_by_organization_id_fkey";
            columns: ["proposed_by", "organization_id"];
            isOneToOne: false;
            referencedRelation: "organization_members";
            referencedColumns: ["user_id", "organization_id"];
          },
        ];
      };
      ai_memory_versions: {
        Row: {
          content: string;
          created_at: string;
          memory_id: string;
          organization_id: string;
          source: string;
          version: number;
          via: Json | null;
        };
        Insert: {
          content: string;
          created_at?: string;
          memory_id: string;
          organization_id: string;
          source: string;
          version: number;
          via?: Json | null;
        };
        Update: {
          content?: string;
          created_at?: string;
          memory_id?: string;
          organization_id?: string;
          source?: string;
          version?: number;
          via?: Json | null;
        };
        Relationships: [
          {
            foreignKeyName: "ai_memory_versions_memory_id_fkey";
            columns: ["memory_id"];
            isOneToOne: false;
            referencedRelation: "ai_memories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ai_memory_versions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ai_organization_settings: {
        Row: {
          enabled: boolean;
          id: string;
          monthly_budget_micro_eur: number;
          organization_id: string;
          revision: number;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          enabled?: boolean;
          id?: string;
          monthly_budget_micro_eur?: number;
          organization_id: string;
          revision?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          enabled?: boolean;
          id?: string;
          monthly_budget_micro_eur?: number;
          organization_id?: string;
          revision?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "ai_organization_settings_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ai_organization_settings_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      ai_run_attempts: {
        Row: {
          cache_read_tokens: number;
          cache_write_tokens: number;
          cost_micro_usd: number;
          created_at: string;
          id: string;
          idempotency_key: string;
          input_tokens: number;
          model_id: string;
          organization_id: string;
          outcome: string;
          output_tokens: number;
          prompt_version: string;
          run_id: string;
        };
        Insert: {
          cache_read_tokens: number;
          cache_write_tokens: number;
          cost_micro_usd: number;
          created_at?: string;
          id?: string;
          idempotency_key: string;
          input_tokens: number;
          model_id: string;
          organization_id: string;
          outcome: string;
          output_tokens: number;
          prompt_version: string;
          run_id: string;
        };
        Update: {
          cache_read_tokens?: number;
          cache_write_tokens?: number;
          cost_micro_usd?: number;
          created_at?: string;
          id?: string;
          idempotency_key?: string;
          input_tokens?: number;
          model_id?: string;
          organization_id?: string;
          outcome?: string;
          output_tokens?: number;
          prompt_version?: string;
          run_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ai_run_attempts_run_id_organization_id_fkey";
            columns: ["run_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "ai_runs";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      ai_runs: {
        Row: {
          created_at: string;
          id: string;
          idempotency_key: string;
          organization_id: string;
          reserved_micro_usd: number;
          settled_at: string | null;
          status: Database["public"]["Enums"]["ai_run_status"];
          thread_id: string | null;
          user_id: string | null;
        };
        Insert: {
          created_at?: string;
          id?: string;
          idempotency_key: string;
          organization_id: string;
          reserved_micro_usd: number;
          settled_at?: string | null;
          status?: Database["public"]["Enums"]["ai_run_status"];
          thread_id?: string | null;
          user_id?: string | null;
        };
        Update: {
          created_at?: string;
          id?: string;
          idempotency_key?: string;
          organization_id?: string;
          reserved_micro_usd?: number;
          settled_at?: string | null;
          status?: Database["public"]["Enums"]["ai_run_status"];
          thread_id?: string | null;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "ai_runs_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ai_runs_thread_id_organization_id_fkey";
            columns: ["thread_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "ai_threads";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "ai_runs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      ai_thread_files: {
        Row: {
          created_at: string;
          file_name: string;
          id: string;
          item_id: string | null;
          mime_type: string;
          organization_id: string;
          page_count: number | null;
          size_bytes: number;
          storage_path: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          file_name: string;
          id: string;
          item_id?: string | null;
          mime_type: string;
          organization_id: string;
          page_count?: number | null;
          size_bytes: number;
          storage_path: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          file_name?: string;
          id?: string;
          item_id?: string | null;
          mime_type?: string;
          organization_id?: string;
          page_count?: number | null;
          size_bytes?: number;
          storage_path?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ai_thread_files_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: true;
            referencedRelation: "ai_thread_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ai_thread_files_user_id_organization_id_fkey";
            columns: ["user_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "organization_members";
            referencedColumns: ["user_id", "organization_id"];
          },
        ];
      };
      ai_thread_items: {
        Row: {
          body: Json;
          created_at: string;
          detail: Json | null;
          id: string;
          idempotency_key: string;
          kind: Database["public"]["Enums"]["ai_thread_item_kind"];
          organization_id: string;
          sequence: number;
          status: Database["public"]["Enums"]["ai_thread_item_status"];
          thread_id: string;
          updated_at: string;
        };
        Insert: {
          body: Json;
          created_at?: string;
          detail?: Json | null;
          id?: string;
          idempotency_key: string;
          kind: Database["public"]["Enums"]["ai_thread_item_kind"];
          organization_id: string;
          sequence: number;
          status: Database["public"]["Enums"]["ai_thread_item_status"];
          thread_id: string;
          updated_at?: string;
        };
        Update: {
          body?: Json;
          created_at?: string;
          detail?: Json | null;
          id?: string;
          idempotency_key?: string;
          kind?: Database["public"]["Enums"]["ai_thread_item_kind"];
          organization_id?: string;
          sequence?: number;
          status?: Database["public"]["Enums"]["ai_thread_item_status"];
          thread_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ai_thread_items_thread_id_organization_id_fkey";
            columns: ["thread_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "ai_threads";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      ai_threads: {
        Row: {
          created_at: string;
          id: string;
          last_sequence: number;
          organization_id: string;
          title: string | null;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id: string;
          last_sequence?: number;
          organization_id: string;
          title?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          last_sequence?: number;
          organization_id?: string;
          title?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ai_threads_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ai_threads_user_id_organization_id_fkey";
            columns: ["user_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "organization_members";
            referencedColumns: ["user_id", "organization_id"];
          },
        ];
      };
      attention_events: {
        Row: {
          created_at: string;
          event_payload: Json;
          event_type: string;
          id: string;
          organization_id: string;
          source_id: string;
          source_type: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          event_payload?: Json;
          event_type: string;
          id?: string;
          organization_id: string;
          source_id: string;
          source_type: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          event_payload?: Json;
          event_type?: string;
          id?: string;
          organization_id?: string;
          source_id?: string;
          source_type?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "attention_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      attention_read_states: {
        Row: {
          created_at: string;
          id: string;
          organization_id: string;
          read_at: string;
          source_id: string;
          source_type: string;
          state_version: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          organization_id: string;
          read_at?: string;
          source_id: string;
          source_type: string;
          state_version: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          organization_id?: string;
          read_at?: string;
          source_id?: string;
          source_type?: string;
          state_version?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "attention_read_states_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      billing_review_signals: {
        Row: {
          id: string;
          organization_id: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "billing_review_signals_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      billing_step_positions: {
        Row: {
          amount_cents: number;
          change_line_id: string | null;
          charging_basis_id: string | null;
          cost_amount_cents: number | null;
          cost_price_quantity: number | null;
          decision: string;
          exclusion_reason: string | null;
          id: string;
          material_line_id: string | null;
          name: string;
          order_line_id: string | null;
          organization_id: string;
          position: number;
          price_quantity: number;
          quantity: number;
          source_key: string;
          source_kind: string;
          step_id: string;
          tax_rate_basis_points: number;
          time_job_id: string | null;
          time_user_id: string | null;
          unit: string;
          unit_label: string;
          unit_price_cents: number;
        };
        Insert: {
          amount_cents: number;
          change_line_id?: string | null;
          charging_basis_id?: string | null;
          cost_amount_cents?: number | null;
          cost_price_quantity?: number | null;
          decision: string;
          exclusion_reason?: string | null;
          id?: string;
          material_line_id?: string | null;
          name: string;
          order_line_id?: string | null;
          organization_id: string;
          position: number;
          price_quantity: number;
          quantity: number;
          source_key?: string;
          source_kind: string;
          step_id: string;
          tax_rate_basis_points: number;
          time_job_id?: string | null;
          time_user_id?: string | null;
          unit: string;
          unit_label: string;
          unit_price_cents: number;
        };
        Update: {
          amount_cents?: number;
          change_line_id?: string | null;
          charging_basis_id?: string | null;
          cost_amount_cents?: number | null;
          cost_price_quantity?: number | null;
          decision?: string;
          exclusion_reason?: string | null;
          id?: string;
          material_line_id?: string | null;
          name?: string;
          order_line_id?: string | null;
          organization_id?: string;
          position?: number;
          price_quantity?: number;
          quantity?: number;
          source_key?: string;
          source_kind?: string;
          step_id?: string;
          tax_rate_basis_points?: number;
          time_job_id?: string | null;
          time_user_id?: string | null;
          unit?: string;
          unit_label?: string;
          unit_price_cents?: number;
        };
        Relationships: [
          {
            foreignKeyName: "billing_step_positions_change_line_fk";
            columns: ["change_line_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "order_change_lines";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "billing_step_positions_charging_basis_fk";
            columns: ["charging_basis_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_charging_bases";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "billing_step_positions_material_line_id_fkey";
            columns: ["material_line_id"];
            isOneToOne: false;
            referencedRelation: "job_material_lines";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "billing_step_positions_order_line_id_fkey";
            columns: ["order_line_id"];
            isOneToOne: false;
            referencedRelation: "order_lines";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "billing_step_positions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "billing_step_positions_step_fk";
            columns: ["step_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "billing_steps";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "billing_step_positions_time_job_fk";
            columns: ["time_job_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      billing_steps: {
        Row: {
          attempt_key: string;
          corrects_step_id: string | null;
          created_at: string;
          created_by: string | null;
          id: string;
          job_id: string | null;
          number: number;
          organization_id: string;
          project_id: string | null;
        };
        Insert: {
          attempt_key: string;
          corrects_step_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          job_id?: string | null;
          number: number;
          organization_id: string;
          project_id?: string | null;
        };
        Update: {
          attempt_key?: string;
          corrects_step_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          job_id?: string | null;
          number?: number;
          organization_id?: string;
          project_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "billing_steps_corrects_fk";
            columns: ["corrects_step_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "billing_steps";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "billing_steps_job_fk";
            columns: ["job_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "billing_steps_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "billing_steps_project_fk";
            columns: ["project_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      client_communication_preference_events: {
        Row: {
          actor_id: string;
          client_id: string;
          created_at: string;
          event_payload: Json;
          event_type: string;
          id: string;
          organization_id: string;
          preference_id: string | null;
        };
        Insert: {
          actor_id: string;
          client_id: string;
          created_at?: string;
          event_payload?: Json;
          event_type: string;
          id?: string;
          organization_id: string;
          preference_id?: string | null;
        };
        Update: {
          actor_id?: string;
          client_id?: string;
          created_at?: string;
          event_payload?: Json;
          event_type?: string;
          id?: string;
          organization_id?: string;
          preference_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "client_communication_preference_events_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_communication_preference_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_communication_preference_events_preference_id_fkey";
            columns: ["preference_id"];
            isOneToOne: false;
            referencedRelation: "client_communication_preferences";
            referencedColumns: ["id"];
          },
        ];
      };
      client_communication_preferences: {
        Row: {
          channel: string;
          client_id: string;
          contact_id: string | null;
          created_at: string;
          created_by: string;
          id: string;
          organization_id: string;
          purpose: string;
          source_note: string | null;
          state: string;
          updated_at: string;
          updated_by: string;
        };
        Insert: {
          channel: string;
          client_id: string;
          contact_id?: string | null;
          created_at?: string;
          created_by: string;
          id?: string;
          organization_id: string;
          purpose: string;
          source_note?: string | null;
          state: string;
          updated_at?: string;
          updated_by: string;
        };
        Update: {
          channel?: string;
          client_id?: string;
          contact_id?: string | null;
          created_at?: string;
          created_by?: string;
          id?: string;
          organization_id?: string;
          purpose?: string;
          source_note?: string | null;
          state?: string;
          updated_at?: string;
          updated_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "client_communication_preferences_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_communication_preferences_contact_id_fkey";
            columns: ["contact_id"];
            isOneToOne: false;
            referencedRelation: "client_contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_communication_preferences_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      client_communication_settings: {
        Row: {
          accessibility_note: string | null;
          client_id: string;
          contact_time_note: string | null;
          created_at: string;
          created_by: string;
          do_not_contact_instruction: string | null;
          id: string;
          language_note: string | null;
          organization_id: string;
          preferred_channel: string | null;
          preferred_contact_id: string | null;
          source_note: string | null;
          updated_at: string;
          updated_by: string;
        };
        Insert: {
          accessibility_note?: string | null;
          client_id: string;
          contact_time_note?: string | null;
          created_at?: string;
          created_by: string;
          do_not_contact_instruction?: string | null;
          id?: string;
          language_note?: string | null;
          organization_id: string;
          preferred_channel?: string | null;
          preferred_contact_id?: string | null;
          source_note?: string | null;
          updated_at?: string;
          updated_by: string;
        };
        Update: {
          accessibility_note?: string | null;
          client_id?: string;
          contact_time_note?: string | null;
          created_at?: string;
          created_by?: string;
          do_not_contact_instruction?: string | null;
          id?: string;
          language_note?: string | null;
          organization_id?: string;
          preferred_channel?: string | null;
          preferred_contact_id?: string | null;
          source_note?: string | null;
          updated_at?: string;
          updated_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "client_communication_settings_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_communication_settings_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_communication_settings_preferred_contact_id_fkey";
            columns: ["preferred_contact_id"];
            isOneToOne: false;
            referencedRelation: "client_contacts";
            referencedColumns: ["id"];
          },
        ];
      };
      client_contacts: {
        Row: {
          client_id: string;
          created_at: string;
          created_by: string | null;
          email: string | null;
          id: string;
          is_active: boolean;
          is_primary: boolean;
          name: string;
          notes: string | null;
          organization_id: string;
          phone: string | null;
          role: string | null;
          site_id: string | null;
          site_role: string | null;
          updated_at: string;
        };
        Insert: {
          client_id: string;
          created_at?: string;
          created_by?: string | null;
          email?: string | null;
          id?: string;
          is_active?: boolean;
          is_primary?: boolean;
          name: string;
          notes?: string | null;
          organization_id: string;
          phone?: string | null;
          role?: string | null;
          site_id?: string | null;
          site_role?: string | null;
          updated_at?: string;
        };
        Update: {
          client_id?: string;
          created_at?: string;
          created_by?: string | null;
          email?: string | null;
          id?: string;
          is_active?: boolean;
          is_primary?: boolean;
          name?: string;
          notes?: string | null;
          organization_id?: string;
          phone?: string | null;
          role?: string | null;
          site_id?: string | null;
          site_role?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "client_contacts_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_contacts_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_contacts_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_contacts_site_fk";
            columns: ["site_id", "client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "client_sites";
            referencedColumns: ["id", "client_id", "organization_id"];
          },
        ];
      };
      client_follow_up_events: {
        Row: {
          actor_id: string;
          client_id: string;
          created_at: string;
          event_payload: Json;
          event_type: string;
          follow_up_id: string;
          id: string;
          organization_id: string;
        };
        Insert: {
          actor_id: string;
          client_id: string;
          created_at?: string;
          event_payload?: Json;
          event_type: string;
          follow_up_id: string;
          id?: string;
          organization_id: string;
        };
        Update: {
          actor_id?: string;
          client_id?: string;
          created_at?: string;
          event_payload?: Json;
          event_type?: string;
          follow_up_id?: string;
          id?: string;
          organization_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "client_follow_up_events_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_follow_up_events_follow_up_id_fkey";
            columns: ["follow_up_id"];
            isOneToOne: false;
            referencedRelation: "client_follow_ups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_follow_up_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      client_follow_ups: {
        Row: {
          cancelled_at: string | null;
          cancelled_by: string | null;
          client_id: string;
          completed_at: string | null;
          completed_by: string | null;
          created_at: string;
          created_by: string;
          due_at: string;
          id: string;
          note: string | null;
          organization_id: string;
          owner_user_id: string;
          resolution_note: string | null;
          source_id: string | null;
          source_type: string | null;
          status: string;
          title: string;
          updated_at: string;
          updated_by: string;
        };
        Insert: {
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          client_id: string;
          completed_at?: string | null;
          completed_by?: string | null;
          created_at?: string;
          created_by: string;
          due_at: string;
          id?: string;
          note?: string | null;
          organization_id: string;
          owner_user_id: string;
          resolution_note?: string | null;
          source_id?: string | null;
          source_type?: string | null;
          status?: string;
          title: string;
          updated_at?: string;
          updated_by: string;
        };
        Update: {
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          client_id?: string;
          completed_at?: string | null;
          completed_by?: string | null;
          created_at?: string;
          created_by?: string;
          due_at?: string;
          id?: string;
          note?: string | null;
          organization_id?: string;
          owner_user_id?: string;
          resolution_note?: string | null;
          source_id?: string | null;
          source_type?: string | null;
          status?: string;
          title?: string;
          updated_at?: string;
          updated_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "client_follow_ups_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_follow_ups_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      client_master_events: {
        Row: {
          actor_id: string | null;
          client_id: string;
          contact_id: string | null;
          created_at: string;
          event_payload: Json;
          event_type: string;
          id: string;
          organization_id: string;
          site_id: string | null;
        };
        Insert: {
          actor_id?: string | null;
          client_id: string;
          contact_id?: string | null;
          created_at?: string;
          event_payload?: Json;
          event_type: string;
          id?: string;
          organization_id: string;
          site_id?: string | null;
        };
        Update: {
          actor_id?: string | null;
          client_id?: string;
          contact_id?: string | null;
          created_at?: string;
          event_payload?: Json;
          event_type?: string;
          id?: string;
          organization_id?: string;
          site_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "client_master_events_client_fk";
            columns: ["client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "client_master_events_contact_id_fkey";
            columns: ["contact_id"];
            isOneToOne: false;
            referencedRelation: "client_contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_master_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_master_events_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "client_sites";
            referencedColumns: ["id"];
          },
        ];
      };
      client_payment_terms: {
        Row: {
          client_id: string;
          discount_basis_points: number | null;
          discount_days: number | null;
          organization_id: string;
          payment_due_days: number | null;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        Insert: {
          client_id: string;
          discount_basis_points?: number | null;
          discount_days?: number | null;
          organization_id: string;
          payment_due_days?: number | null;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Update: {
          client_id?: string;
          discount_basis_points?: number | null;
          discount_days?: number | null;
          organization_id?: string;
          payment_due_days?: number | null;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "client_payment_terms_client_fk";
            columns: ["client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "client_payment_terms_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      client_price_condition_leistungen: {
        Row: {
          condition_id: string;
          leistung_id: string;
          organization_id: string;
          sale_price_cents: number;
        };
        Insert: {
          condition_id: string;
          leistung_id: string;
          organization_id: string;
          sale_price_cents: number;
        };
        Update: {
          condition_id?: string;
          leistung_id?: string;
          organization_id?: string;
          sale_price_cents?: number;
        };
        Relationships: [
          {
            foreignKeyName: "client_price_condition_leistungen_condition_fk";
            columns: ["condition_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "client_price_conditions";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "client_price_condition_leistungen_leistung_fk";
            columns: ["leistung_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "leistungen";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "client_price_condition_leistungen_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      client_price_conditions: {
        Row: {
          anfahrt_discount_tenths: number;
          arbeit_discount_tenths: number;
          attempt_key: string;
          client_id: string;
          created_at: string;
          created_by: string | null;
          id: string;
          material_discount_tenths: number;
          organization_id: string;
          valid_from: string;
          version: number;
        };
        Insert: {
          anfahrt_discount_tenths: number;
          arbeit_discount_tenths: number;
          attempt_key: string;
          client_id: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          material_discount_tenths: number;
          organization_id: string;
          valid_from: string;
          version: number;
        };
        Update: {
          anfahrt_discount_tenths?: number;
          arbeit_discount_tenths?: number;
          attempt_key?: string;
          client_id?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          material_discount_tenths?: number;
          organization_id?: string;
          valid_from?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "client_price_conditions_client_fk";
            columns: ["client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "client_price_conditions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      client_request_events: {
        Row: {
          created_at: string;
          created_by: string | null;
          event_payload: Json;
          event_type: string;
          id: string;
          organization_id: string;
          request_id: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          event_payload?: Json;
          event_type: string;
          id?: string;
          organization_id: string;
          request_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          event_payload?: Json;
          event_type?: string;
          id?: string;
          organization_id?: string;
          request_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "client_request_events_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_request_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_request_events_request_id_fkey";
            columns: ["request_id"];
            isOneToOne: false;
            referencedRelation: "client_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      client_requests: {
        Row: {
          assigned_to: string | null;
          attempt_key: string | null;
          callback_due_at: string | null;
          caller_address: string | null;
          caller_email: string | null;
          caller_name: string | null;
          caller_phone: string | null;
          category: Database["public"]["Enums"]["request_category"];
          client_id: string | null;
          closed_at: string | null;
          closed_by: string | null;
          closed_note: string | null;
          closed_reason:
            | Database["public"]["Enums"]["request_close_reason"]
            | null;
          contact_id: string | null;
          converted_at: string | null;
          converted_by: string | null;
          converted_job_id: string | null;
          converted_offer_id: string | null;
          converted_project_id: string | null;
          created_at: string;
          created_by: string | null;
          details: string | null;
          equipment_id: string | null;
          id: string;
          organization_id: string;
          received_at: string;
          request_number: string | null;
          site_id: string | null;
          source: Database["public"]["Enums"]["request_source"];
          status: Database["public"]["Enums"]["request_status"];
          summary: string;
          updated_at: string;
          urgency: Database["public"]["Enums"]["request_urgency"];
        };
        Insert: {
          assigned_to?: string | null;
          attempt_key?: string | null;
          callback_due_at?: string | null;
          caller_address?: string | null;
          caller_email?: string | null;
          caller_name?: string | null;
          caller_phone?: string | null;
          category?: Database["public"]["Enums"]["request_category"];
          client_id?: string | null;
          closed_at?: string | null;
          closed_by?: string | null;
          closed_note?: string | null;
          closed_reason?:
            | Database["public"]["Enums"]["request_close_reason"]
            | null;
          contact_id?: string | null;
          converted_at?: string | null;
          converted_by?: string | null;
          converted_job_id?: string | null;
          converted_offer_id?: string | null;
          converted_project_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          details?: string | null;
          equipment_id?: string | null;
          id?: string;
          organization_id: string;
          received_at?: string;
          request_number?: string | null;
          site_id?: string | null;
          source?: Database["public"]["Enums"]["request_source"];
          status?: Database["public"]["Enums"]["request_status"];
          summary: string;
          updated_at?: string;
          urgency?: Database["public"]["Enums"]["request_urgency"];
        };
        Update: {
          assigned_to?: string | null;
          attempt_key?: string | null;
          callback_due_at?: string | null;
          caller_address?: string | null;
          caller_email?: string | null;
          caller_name?: string | null;
          caller_phone?: string | null;
          category?: Database["public"]["Enums"]["request_category"];
          client_id?: string | null;
          closed_at?: string | null;
          closed_by?: string | null;
          closed_note?: string | null;
          closed_reason?:
            | Database["public"]["Enums"]["request_close_reason"]
            | null;
          contact_id?: string | null;
          converted_at?: string | null;
          converted_by?: string | null;
          converted_job_id?: string | null;
          converted_offer_id?: string | null;
          converted_project_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          details?: string | null;
          equipment_id?: string | null;
          id?: string;
          organization_id?: string;
          received_at?: string;
          request_number?: string | null;
          site_id?: string | null;
          source?: Database["public"]["Enums"]["request_source"];
          status?: Database["public"]["Enums"]["request_status"];
          summary?: string;
          updated_at?: string;
          urgency?: Database["public"]["Enums"]["request_urgency"];
        };
        Relationships: [
          {
            foreignKeyName: "client_requests_assigned_to_fkey";
            columns: ["assigned_to"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_requests_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_requests_closed_by_fkey";
            columns: ["closed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_requests_contact_id_fkey";
            columns: ["contact_id"];
            isOneToOne: false;
            referencedRelation: "client_contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_requests_converted_by_fkey";
            columns: ["converted_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_requests_converted_job_id_fkey";
            columns: ["converted_job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_requests_converted_offer_fk";
            columns: ["converted_offer_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "offers";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "client_requests_converted_project_id_fkey";
            columns: ["converted_project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_requests_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_requests_equipment_fk";
            columns: ["equipment_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "installed_equipment";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "client_requests_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_requests_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "client_sites";
            referencedColumns: ["id"];
          },
        ];
      };
      client_site_roles: {
        Row: {
          client_id: string;
          created_at: string;
          created_by: string | null;
          ended_by: string | null;
          ends_on: string | null;
          holder_client_id: string;
          id: string;
          organization_id: string;
          role: string;
          site_id: string;
          starts_on: string | null;
          updated_at: string;
        };
        Insert: {
          client_id: string;
          created_at?: string;
          created_by?: string | null;
          ended_by?: string | null;
          ends_on?: string | null;
          holder_client_id: string;
          id?: string;
          organization_id: string;
          role: string;
          site_id: string;
          starts_on?: string | null;
          updated_at?: string;
        };
        Update: {
          client_id?: string;
          created_at?: string;
          created_by?: string | null;
          ended_by?: string | null;
          ends_on?: string | null;
          holder_client_id?: string;
          id?: string;
          organization_id?: string;
          role?: string;
          site_id?: string;
          starts_on?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "client_site_roles_holder_fk";
            columns: ["holder_client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "client_site_roles_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_site_roles_site_fk";
            columns: ["site_id", "client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "client_sites";
            referencedColumns: ["id", "client_id", "organization_id"];
          },
        ];
      };
      client_sites: {
        Row: {
          access_notes: string | null;
          city: string | null;
          client_id: string;
          created_at: string;
          created_by: string | null;
          id: string;
          is_active: boolean;
          is_primary: boolean;
          name: string;
          notes: string | null;
          organization_id: string;
          postal_code: string | null;
          primary_contact_id: string | null;
          source_number: string | null;
          street: string | null;
          updated_at: string;
        };
        Insert: {
          access_notes?: string | null;
          city?: string | null;
          client_id: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          is_primary?: boolean;
          name: string;
          notes?: string | null;
          organization_id: string;
          postal_code?: string | null;
          primary_contact_id?: string | null;
          source_number?: string | null;
          street?: string | null;
          updated_at?: string;
        };
        Update: {
          access_notes?: string | null;
          city?: string | null;
          client_id?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          is_primary?: boolean;
          name?: string;
          notes?: string | null;
          organization_id?: string;
          postal_code?: string | null;
          primary_contact_id?: string | null;
          source_number?: string | null;
          street?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "client_sites_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_sites_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_sites_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_sites_primary_contact_id_fkey";
            columns: ["primary_contact_id"];
            isOneToOne: false;
            referencedRelation: "client_contacts";
            referencedColumns: ["id"];
          },
        ];
      };
      clients: {
        Row: {
          address: string | null;
          archived_at: string | null;
          client_type: Database["public"]["Enums"]["client_type"];
          created_at: string;
          customer_number: string | null;
          email: string | null;
          id: string;
          invoice_delivery: string;
          invoice_email: string | null;
          name: string;
          notes: string | null;
          organization_id: string;
          phone: string | null;
          source_number: string | null;
          updated_at: string;
        };
        Insert: {
          address?: string | null;
          archived_at?: string | null;
          client_type?: Database["public"]["Enums"]["client_type"];
          created_at?: string;
          customer_number?: string | null;
          email?: string | null;
          id?: string;
          invoice_delivery?: string;
          invoice_email?: string | null;
          name: string;
          notes?: string | null;
          organization_id: string;
          phone?: string | null;
          source_number?: string | null;
          updated_at?: string;
        };
        Update: {
          address?: string | null;
          archived_at?: string | null;
          client_type?: Database["public"]["Enums"]["client_type"];
          created_at?: string;
          customer_number?: string | null;
          email?: string | null;
          id?: string;
          invoice_delivery?: string;
          invoice_email?: string | null;
          name?: string;
          notes?: string | null;
          organization_id?: string;
          phone?: string | null;
          source_number?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "clients_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      company_document_profile_events: {
        Row: {
          actor_id: string | null;
          attempt_key: string;
          created_at: string;
          field: string;
          id: string;
          new_value: string | null;
          old_value: string | null;
          organization_id: string;
          profile_version: number | null;
        };
        Insert: {
          actor_id?: string | null;
          attempt_key: string;
          created_at?: string;
          field: string;
          id?: string;
          new_value?: string | null;
          old_value?: string | null;
          organization_id: string;
          profile_version?: number | null;
        };
        Update: {
          actor_id?: string | null;
          attempt_key?: string;
          created_at?: string;
          field?: string;
          id?: string;
          new_value?: string | null;
          old_value?: string | null;
          organization_id?: string;
          profile_version?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "company_document_profile_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      company_document_profiles: {
        Row: {
          bank_name: string;
          bic: string;
          city: string;
          company_name: string;
          email: string;
          iban: string;
          logo_mime_type: string | null;
          logo_size_bytes: number | null;
          logo_storage_path: string | null;
          managing_directors: string;
          offer_closing_text: string;
          offer_opening_text: string;
          offer_validity_days: number;
          organization_id: string;
          phone: string;
          postal_code: string;
          register_court: string;
          register_number: string;
          standard_tax_rate_basis_points: number;
          stationery_first_bottom_mm: number;
          stationery_first_left_mm: number;
          stationery_first_mime_type: string | null;
          stationery_first_right_mm: number;
          stationery_first_size_bytes: number | null;
          stationery_first_storage_path: string | null;
          stationery_first_top_mm: number;
          stationery_following_bottom_mm: number;
          stationery_following_left_mm: number;
          stationery_following_mime_type: string | null;
          stationery_following_right_mm: number;
          stationery_following_size_bytes: number | null;
          stationery_following_storage_path: string | null;
          stationery_following_top_mm: number;
          street: string;
          tax_number: string;
          updated_at: string;
          updated_by: string | null;
          vat_id: string;
          version: number;
          website: string;
        };
        Insert: {
          bank_name?: string;
          bic?: string;
          city?: string;
          company_name?: string;
          email?: string;
          iban?: string;
          logo_mime_type?: string | null;
          logo_size_bytes?: number | null;
          logo_storage_path?: string | null;
          managing_directors?: string;
          offer_closing_text?: string;
          offer_opening_text?: string;
          offer_validity_days?: number;
          organization_id: string;
          phone?: string;
          postal_code?: string;
          register_court?: string;
          register_number?: string;
          standard_tax_rate_basis_points?: number;
          stationery_first_bottom_mm?: number;
          stationery_first_left_mm?: number;
          stationery_first_mime_type?: string | null;
          stationery_first_right_mm?: number;
          stationery_first_size_bytes?: number | null;
          stationery_first_storage_path?: string | null;
          stationery_first_top_mm?: number;
          stationery_following_bottom_mm?: number;
          stationery_following_left_mm?: number;
          stationery_following_mime_type?: string | null;
          stationery_following_right_mm?: number;
          stationery_following_size_bytes?: number | null;
          stationery_following_storage_path?: string | null;
          stationery_following_top_mm?: number;
          street?: string;
          tax_number?: string;
          updated_at?: string;
          updated_by?: string | null;
          vat_id?: string;
          version?: number;
          website?: string;
        };
        Update: {
          bank_name?: string;
          bic?: string;
          city?: string;
          company_name?: string;
          email?: string;
          iban?: string;
          logo_mime_type?: string | null;
          logo_size_bytes?: number | null;
          logo_storage_path?: string | null;
          managing_directors?: string;
          offer_closing_text?: string;
          offer_opening_text?: string;
          offer_validity_days?: number;
          organization_id?: string;
          phone?: string;
          postal_code?: string;
          register_court?: string;
          register_number?: string;
          standard_tax_rate_basis_points?: number;
          stationery_first_bottom_mm?: number;
          stationery_first_left_mm?: number;
          stationery_first_mime_type?: string | null;
          stationery_first_right_mm?: number;
          stationery_first_size_bytes?: number | null;
          stationery_first_storage_path?: string | null;
          stationery_first_top_mm?: number;
          stationery_following_bottom_mm?: number;
          stationery_following_left_mm?: number;
          stationery_following_mime_type?: string | null;
          stationery_following_right_mm?: number;
          stationery_following_size_bytes?: number | null;
          stationery_following_storage_path?: string | null;
          stationery_following_top_mm?: number;
          street?: string;
          tax_number?: string;
          updated_at?: string;
          updated_by?: string | null;
          vat_id?: string;
          version?: number;
          website?: string;
        };
        Relationships: [
          {
            foreignKeyName: "company_document_profiles_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      document_audit_events: {
        Row: {
          actor_id: string | null;
          created_at: string;
          document_id: string | null;
          event_payload: Json;
          event_type: string;
          folder_id: string | null;
          id: string;
          organization_id: string;
        };
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          document_id?: string | null;
          event_payload?: Json;
          event_type: string;
          folder_id?: string | null;
          id?: string;
          organization_id: string;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          document_id?: string | null;
          event_payload?: Json;
          event_type?: string;
          folder_id?: string | null;
          id?: string;
          organization_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "document_audit_events_actor_id_fkey";
            columns: ["actor_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_audit_events_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_audit_events_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "ordinary_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_audit_events_folder_id_fkey";
            columns: ["folder_id"];
            isOneToOne: false;
            referencedRelation: "document_folders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_audit_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      document_deliveries: {
        Row: {
          attachment_content_hash: string;
          attempt_key: string;
          attempts: number;
          channel: string;
          created_at: string;
          created_by: string | null;
          dispatched_at: string | null;
          document_id: string;
          email_subject: string | null;
          failure_code: string | null;
          from_header: string | null;
          id: string;
          invoice_id: string | null;
          message_text: string | null;
          note: string;
          offer_revision_id: string | null;
          organization_id: string;
          outcome_unknown_at: string | null;
          provider_message_id: string | null;
          recipient_email: string | null;
          reply_to: string | null;
          sender_name: string | null;
          service_report_id: string | null;
          state: string;
          subject_kind: string;
          updated_at: string;
        };
        Insert: {
          attachment_content_hash: string;
          attempt_key: string;
          attempts?: number;
          channel: string;
          created_at?: string;
          created_by?: string | null;
          dispatched_at?: string | null;
          document_id: string;
          email_subject?: string | null;
          failure_code?: string | null;
          from_header?: string | null;
          id?: string;
          invoice_id?: string | null;
          message_text?: string | null;
          note?: string;
          offer_revision_id?: string | null;
          organization_id: string;
          outcome_unknown_at?: string | null;
          provider_message_id?: string | null;
          recipient_email?: string | null;
          reply_to?: string | null;
          sender_name?: string | null;
          service_report_id?: string | null;
          state: string;
          subject_kind: string;
          updated_at?: string;
        };
        Update: {
          attachment_content_hash?: string;
          attempt_key?: string;
          attempts?: number;
          channel?: string;
          created_at?: string;
          created_by?: string | null;
          dispatched_at?: string | null;
          document_id?: string;
          email_subject?: string | null;
          failure_code?: string | null;
          from_header?: string | null;
          id?: string;
          invoice_id?: string | null;
          message_text?: string | null;
          note?: string;
          offer_revision_id?: string | null;
          organization_id?: string;
          outcome_unknown_at?: string | null;
          provider_message_id?: string | null;
          recipient_email?: string | null;
          reply_to?: string | null;
          sender_name?: string | null;
          service_report_id?: string | null;
          state?: string;
          subject_kind?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "document_deliveries_document_fk";
            columns: ["document_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "document_deliveries_document_fk";
            columns: ["document_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "ordinary_documents";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "document_deliveries_invoice_fk";
            columns: ["invoice_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "invoices";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "document_deliveries_offer_revision_fk";
            columns: ["offer_revision_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "offer_revisions";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "document_deliveries_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_deliveries_service_report_fk";
            columns: ["service_report_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_service_reports";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      document_delivery_events: {
        Row: {
          actor_id: string | null;
          attempt: number;
          created_at: string;
          delivery_id: string;
          event_type: string;
          failure_code: string | null;
          id: string;
          organization_id: string;
          state: string;
        };
        Insert: {
          actor_id?: string | null;
          attempt: number;
          created_at?: string;
          delivery_id: string;
          event_type: string;
          failure_code?: string | null;
          id?: string;
          organization_id: string;
          state: string;
        };
        Update: {
          actor_id?: string | null;
          attempt?: number;
          created_at?: string;
          delivery_id?: string;
          event_type?: string;
          failure_code?: string | null;
          id?: string;
          organization_id?: string;
          state?: string;
        };
        Relationships: [
          {
            foreignKeyName: "document_delivery_events_delivery_fk";
            columns: ["delivery_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "document_deliveries";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "document_delivery_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      document_folders: {
        Row: {
          created_at: string;
          created_by: string;
          deleted_at: string | null;
          id: string;
          name: string;
          organization_id: string;
          parent_folder_id: string | null;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          deleted_at?: string | null;
          id?: string;
          name: string;
          organization_id: string;
          parent_folder_id?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          deleted_at?: string | null;
          id?: string;
          name?: string;
          organization_id?: string;
          parent_folder_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "document_folders_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_folders_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_folders_parent_folder_id_fkey";
            columns: ["parent_folder_id"];
            isOneToOne: false;
            referencedRelation: "document_folders";
            referencedColumns: ["id"];
          },
        ];
      };
      document_links: {
        Row: {
          client_id: string | null;
          created_at: string;
          created_by: string;
          document_id: string;
          employee_id: string | null;
          equipment_id: string | null;
          id: string;
          job_id: string | null;
          maintenance_coverage_id: string | null;
          offer_id: string | null;
          organization_id: string;
          project_id: string | null;
          request_id: string | null;
          service_case_id: string | null;
        };
        Insert: {
          client_id?: string | null;
          created_at?: string;
          created_by: string;
          document_id: string;
          employee_id?: string | null;
          equipment_id?: string | null;
          id?: string;
          job_id?: string | null;
          maintenance_coverage_id?: string | null;
          offer_id?: string | null;
          organization_id: string;
          project_id?: string | null;
          request_id?: string | null;
          service_case_id?: string | null;
        };
        Update: {
          client_id?: string | null;
          created_at?: string;
          created_by?: string;
          document_id?: string;
          employee_id?: string | null;
          equipment_id?: string | null;
          id?: string;
          job_id?: string | null;
          maintenance_coverage_id?: string | null;
          offer_id?: string | null;
          organization_id?: string;
          project_id?: string | null;
          request_id?: string | null;
          service_case_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "document_links_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_links_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_links_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_links_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "ordinary_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_links_employee_id_fkey";
            columns: ["employee_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_links_equipment_fk";
            columns: ["equipment_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "installed_equipment";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "document_links_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_links_maintenance_coverage_fk";
            columns: ["maintenance_coverage_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_coverages";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "document_links_offer_fk";
            columns: ["offer_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "offers";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "document_links_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_links_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_links_request_id_fkey";
            columns: ["request_id"];
            isOneToOne: false;
            referencedRelation: "client_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_links_service_case_id_fkey";
            columns: ["service_case_id"];
            isOneToOne: false;
            referencedRelation: "service_cases";
            referencedColumns: ["id"];
          },
        ];
      };
      document_versions: {
        Row: {
          created_at: string;
          document_id: string;
          id: string;
          mime_type: string | null;
          organization_id: string;
          original_file_name: string;
          size_bytes: number;
          storage_bucket: string;
          storage_path: string;
          uploaded_by: string;
          version_number: number;
        };
        Insert: {
          created_at?: string;
          document_id: string;
          id?: string;
          mime_type?: string | null;
          organization_id: string;
          original_file_name: string;
          size_bytes: number;
          storage_bucket?: string;
          storage_path: string;
          uploaded_by: string;
          version_number: number;
        };
        Update: {
          created_at?: string;
          document_id?: string;
          id?: string;
          mime_type?: string | null;
          organization_id?: string;
          original_file_name?: string;
          size_bytes?: number;
          storage_bucket?: string;
          storage_path?: string;
          uploaded_by?: string;
          version_number?: number;
        };
        Relationships: [
          {
            foreignKeyName: "document_versions_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_versions_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "ordinary_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_versions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_versions_uploaded_by_fkey";
            columns: ["uploaded_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      documents: {
        Row: {
          category: string;
          copied_from_document_id: string | null;
          created_at: string;
          current_version_number: number;
          delete_reason: string | null;
          deleted_at: string | null;
          deleted_by: string | null;
          display_name: string;
          document_date: string;
          filed_at: string | null;
          filed_by: string | null;
          folder_id: string | null;
          id: string;
          metadata: Json;
          mime_type: string | null;
          organization_id: string;
          original_file_name: string;
          retention_class:
            | Database["public"]["Enums"]["document_retention_class"]
            | null;
          retention_ends_on: string | null;
          size_bytes: number;
          source_reference: string | null;
          source_system: string | null;
          storage_bucket: string;
          storage_path: string;
          updated_at: string;
          uploaded_by: string;
        };
        Insert: {
          category?: string;
          copied_from_document_id?: string | null;
          created_at?: string;
          current_version_number?: number;
          delete_reason?: string | null;
          deleted_at?: string | null;
          deleted_by?: string | null;
          display_name: string;
          document_date?: string;
          filed_at?: string | null;
          filed_by?: string | null;
          folder_id?: string | null;
          id?: string;
          metadata?: Json;
          mime_type?: string | null;
          organization_id: string;
          original_file_name: string;
          retention_class?:
            | Database["public"]["Enums"]["document_retention_class"]
            | null;
          retention_ends_on?: string | null;
          size_bytes: number;
          source_reference?: string | null;
          source_system?: string | null;
          storage_bucket?: string;
          storage_path: string;
          updated_at?: string;
          uploaded_by: string;
        };
        Update: {
          category?: string;
          copied_from_document_id?: string | null;
          created_at?: string;
          current_version_number?: number;
          delete_reason?: string | null;
          deleted_at?: string | null;
          deleted_by?: string | null;
          display_name?: string;
          document_date?: string;
          filed_at?: string | null;
          filed_by?: string | null;
          folder_id?: string | null;
          id?: string;
          metadata?: Json;
          mime_type?: string | null;
          organization_id?: string;
          original_file_name?: string;
          retention_class?:
            | Database["public"]["Enums"]["document_retention_class"]
            | null;
          retention_ends_on?: string | null;
          size_bytes?: number;
          source_reference?: string | null;
          source_system?: string | null;
          storage_bucket?: string;
          storage_path?: string;
          updated_at?: string;
          uploaded_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "documents_copied_from_document_id_fkey";
            columns: ["copied_from_document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "documents_copied_from_document_id_fkey";
            columns: ["copied_from_document_id"];
            isOneToOne: false;
            referencedRelation: "ordinary_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "documents_deleted_by_fkey";
            columns: ["deleted_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "documents_filed_by_fkey";
            columns: ["filed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "documents_folder_id_fkey";
            columns: ["folder_id"];
            isOneToOne: false;
            referencedRelation: "document_folders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "documents_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "documents_uploaded_by_fkey";
            columns: ["uploaded_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      email_change_challenges: {
        Row: {
          challenge_id: string;
          completion_started_at: string | null;
          completion_token: string | null;
          created_at: string;
          current_email: string;
          current_email_attempt_count: number;
          current_email_code_expires_at: string | null;
          current_email_code_hash: string | null;
          current_email_last_sent_at: string | null;
          current_email_verified_at: string | null;
          current_email_verified_expires_at: string | null;
          new_email: string | null;
          new_email_attempt_count: number;
          new_email_code_expires_at: string | null;
          new_email_code_hash: string | null;
          new_email_last_sent_at: string | null;
          new_email_requested_at: string | null;
          status: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          challenge_id?: string;
          completion_started_at?: string | null;
          completion_token?: string | null;
          created_at?: string;
          current_email: string;
          current_email_attempt_count?: number;
          current_email_code_expires_at?: string | null;
          current_email_code_hash?: string | null;
          current_email_last_sent_at?: string | null;
          current_email_verified_at?: string | null;
          current_email_verified_expires_at?: string | null;
          new_email?: string | null;
          new_email_attempt_count?: number;
          new_email_code_expires_at?: string | null;
          new_email_code_hash?: string | null;
          new_email_last_sent_at?: string | null;
          new_email_requested_at?: string | null;
          status?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          challenge_id?: string;
          completion_started_at?: string | null;
          completion_token?: string | null;
          created_at?: string;
          current_email?: string;
          current_email_attempt_count?: number;
          current_email_code_expires_at?: string | null;
          current_email_code_hash?: string | null;
          current_email_last_sent_at?: string | null;
          current_email_verified_at?: string | null;
          current_email_verified_expires_at?: string | null;
          new_email?: string | null;
          new_email_attempt_count?: number;
          new_email_code_expires_at?: string | null;
          new_email_code_hash?: string | null;
          new_email_last_sent_at?: string | null;
          new_email_requested_at?: string | null;
          status?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      employee_capabilities: {
        Row: {
          capability_id: string;
          capability_kind: string;
          confirmation_status: string;
          confirmed_at: string | null;
          confirmed_by: string | null;
          created_at: string;
          created_by: string | null;
          employee_record_id: string;
          evidence_state: string;
          id: string;
          issuer: string | null;
          operational_note: string | null;
          organization_id: string;
          renewal_due_date: string | null;
          superseded_at: string | null;
          supersedes_id: string | null;
          updated_at: string;
          updated_by: string | null;
          valid_from: string;
          valid_until: string | null;
        };
        Insert: {
          capability_id: string;
          capability_kind: string;
          confirmation_status?: string;
          confirmed_at?: string | null;
          confirmed_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          employee_record_id: string;
          evidence_state?: string;
          id?: string;
          issuer?: string | null;
          operational_note?: string | null;
          organization_id: string;
          renewal_due_date?: string | null;
          superseded_at?: string | null;
          supersedes_id?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          valid_from: string;
          valid_until?: string | null;
        };
        Update: {
          capability_id?: string;
          capability_kind?: string;
          confirmation_status?: string;
          confirmed_at?: string | null;
          confirmed_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          employee_record_id?: string;
          evidence_state?: string;
          id?: string;
          issuer?: string | null;
          operational_note?: string | null;
          organization_id?: string;
          renewal_due_date?: string | null;
          superseded_at?: string | null;
          supersedes_id?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          valid_from?: string;
          valid_until?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "employee_capabilities_capability_id_fkey";
            columns: ["capability_id"];
            isOneToOne: false;
            referencedRelation: "organization_capabilities";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "employee_capabilities_employee_record_id_fkey";
            columns: ["employee_record_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "employee_capabilities_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "employee_capabilities_supersedes_id_fkey";
            columns: ["supersedes_id"];
            isOneToOne: false;
            referencedRelation: "employee_capabilities";
            referencedColumns: ["id"];
          },
        ];
      };
      employee_record_events: {
        Row: {
          created_at: string;
          created_by: string | null;
          employee_record_id: string;
          event_payload: Json;
          event_type: string;
          id: string;
          organization_id: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          employee_record_id: string;
          event_payload?: Json;
          event_type: string;
          id?: string;
          organization_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          employee_record_id?: string;
          event_payload?: Json;
          event_type?: string;
          id?: string;
          organization_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "employee_record_events_employee_record_id_fkey";
            columns: ["employee_record_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "employee_record_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      employee_records: {
        Row: {
          city: string | null;
          created_at: string;
          created_by: string | null;
          emergency_contact_name: string | null;
          emergency_contact_phone: string | null;
          employee_number: string | null;
          entry_date: string | null;
          exit_date: string | null;
          first_name: string | null;
          id: string;
          invite_id: string | null;
          last_name: string | null;
          notes: string | null;
          organization_id: string;
          phone: string | null;
          postal_code: string | null;
          private_email: string | null;
          street: string | null;
          updated_at: string;
          user_id: string | null;
        };
        Insert: {
          city?: string | null;
          created_at?: string;
          created_by?: string | null;
          emergency_contact_name?: string | null;
          emergency_contact_phone?: string | null;
          employee_number?: string | null;
          entry_date?: string | null;
          exit_date?: string | null;
          first_name?: string | null;
          id?: string;
          invite_id?: string | null;
          last_name?: string | null;
          notes?: string | null;
          organization_id: string;
          phone?: string | null;
          postal_code?: string | null;
          private_email?: string | null;
          street?: string | null;
          updated_at?: string;
          user_id?: string | null;
        };
        Update: {
          city?: string | null;
          created_at?: string;
          created_by?: string | null;
          emergency_contact_name?: string | null;
          emergency_contact_phone?: string | null;
          employee_number?: string | null;
          entry_date?: string | null;
          exit_date?: string | null;
          first_name?: string | null;
          id?: string;
          invite_id?: string | null;
          last_name?: string | null;
          notes?: string | null;
          organization_id?: string;
          phone?: string | null;
          postal_code?: string | null;
          private_email?: string | null;
          street?: string | null;
          updated_at?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "employee_records_invite_id_fkey";
            columns: ["invite_id"];
            isOneToOne: false;
            referencedRelation: "organization_invites";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "employee_records_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      employment_conditions: {
        Row: {
          created_at: string;
          created_by: string | null;
          employee_record_id: string;
          employment_type: string;
          id: string;
          note: string | null;
          organization_id: string;
          updated_at: string;
          vacation_days_per_year: number | null;
          valid_from: string;
          weekly_hours: number | null;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          employee_record_id: string;
          employment_type: string;
          id?: string;
          note?: string | null;
          organization_id: string;
          updated_at?: string;
          vacation_days_per_year?: number | null;
          valid_from: string;
          weekly_hours?: number | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          employee_record_id?: string;
          employment_type?: string;
          id?: string;
          note?: string | null;
          organization_id?: string;
          updated_at?: string;
          vacation_days_per_year?: number | null;
          valid_from?: string;
          weekly_hours?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "employment_conditions_employee_record_id_fkey";
            columns: ["employee_record_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "employment_conditions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      employment_target_signals: {
        Row: {
          employee_record_id: string | null;
          id: string;
          organization_id: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          employee_record_id?: string | null;
          id?: string;
          organization_id: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          employee_record_id?: string | null;
          id?: string;
          organization_id?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "employment_target_signals_employee_record_id_fkey";
            columns: ["employee_record_id"];
            isOneToOne: true;
            referencedRelation: "employee_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "employment_target_signals_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      entry_change_requests: {
        Row: {
          change_type: Database["public"]["Enums"]["entry_change_type"];
          created_at: string;
          entry_id: string;
          id: string;
          organization_id: string;
          original_timestamp: string | null;
          paired_entry_id: string | null;
          proposed_timestamp: string | null;
          requested_by: string;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: Database["public"]["Enums"]["change_request_status"];
          updated_at: string;
        };
        Insert: {
          change_type: Database["public"]["Enums"]["entry_change_type"];
          created_at?: string;
          entry_id: string;
          id?: string;
          organization_id: string;
          original_timestamp?: string | null;
          paired_entry_id?: string | null;
          proposed_timestamp?: string | null;
          requested_by: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["change_request_status"];
          updated_at?: string;
        };
        Update: {
          change_type?: Database["public"]["Enums"]["entry_change_type"];
          created_at?: string;
          entry_id?: string;
          id?: string;
          organization_id?: string;
          original_timestamp?: string | null;
          paired_entry_id?: string | null;
          proposed_timestamp?: string | null;
          requested_by?: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["change_request_status"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "entry_change_requests_entry_id_fkey";
            columns: ["entry_id"];
            isOneToOne: false;
            referencedRelation: "time_entries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "entry_change_requests_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "entry_change_requests_paired_entry_id_fkey";
            columns: ["paired_entry_id"];
            isOneToOne: false;
            referencedRelation: "time_entries";
            referencedColumns: ["id"];
          },
        ];
      };
      field_sync_refusals: {
        Row: {
          captured_at: string;
          code: string;
          fingerprint: string;
          id: string;
          job_id: string | null;
          kind: string;
          material_line_id: string | null;
          operation_id: string;
          organization_id: string;
          outcome: string;
          received_at: string;
          sent_at: string;
          settled_at: string | null;
          settled_by: string | null;
          settled_by_kind: string | null;
          user_id: string;
        };
        Insert: {
          captured_at: string;
          code: string;
          fingerprint: string;
          id?: string;
          job_id?: string | null;
          kind: string;
          material_line_id?: string | null;
          operation_id: string;
          organization_id: string;
          outcome: string;
          received_at?: string;
          sent_at: string;
          settled_at?: string | null;
          settled_by?: string | null;
          settled_by_kind?: string | null;
          user_id: string;
        };
        Update: {
          captured_at?: string;
          code?: string;
          fingerprint?: string;
          id?: string;
          job_id?: string | null;
          kind?: string;
          material_line_id?: string | null;
          operation_id?: string;
          organization_id?: string;
          outcome?: string;
          received_at?: string;
          sent_at?: string;
          settled_at?: string | null;
          settled_by?: string | null;
          settled_by_kind?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "field_sync_refusals_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      installed_equipment: {
        Row: {
          archive_reason: string | null;
          archived_at: string | null;
          archived_by: string | null;
          category: Database["public"]["Enums"]["installed_equipment_category"];
          client_id: string;
          commissioning_date: string | null;
          created_at: string;
          created_by: string;
          equipment_number: string;
          id: string;
          installation_date: string | null;
          location_detail: string | null;
          manufacturer: string | null;
          model: string | null;
          name: string;
          organization_id: string;
          parent_equipment_id: string | null;
          predecessor_equipment_id: string | null;
          site_id: string;
          source_number: string | null;
          state: Database["public"]["Enums"]["installed_equipment_state"];
          subtype:
            | Database["public"]["Enums"]["installed_equipment_subtype"]
            | null;
          technical_notes: string | null;
          updated_at: string;
          updated_by: string;
          version: number;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
          warranty_basis: string | null;
          warranty_end_date: string | null;
          warranty_provider: string | null;
          warranty_start_date: string | null;
        };
        Insert: {
          archive_reason?: string | null;
          archived_at?: string | null;
          archived_by?: string | null;
          category: Database["public"]["Enums"]["installed_equipment_category"];
          client_id: string;
          commissioning_date?: string | null;
          created_at?: string;
          created_by: string;
          equipment_number: string;
          id?: string;
          installation_date?: string | null;
          location_detail?: string | null;
          manufacturer?: string | null;
          model?: string | null;
          name: string;
          organization_id: string;
          parent_equipment_id?: string | null;
          predecessor_equipment_id?: string | null;
          site_id: string;
          source_number?: string | null;
          state: Database["public"]["Enums"]["installed_equipment_state"];
          subtype?:
            | Database["public"]["Enums"]["installed_equipment_subtype"]
            | null;
          technical_notes?: string | null;
          updated_at?: string;
          updated_by: string;
          version?: number;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
          warranty_basis?: string | null;
          warranty_end_date?: string | null;
          warranty_provider?: string | null;
          warranty_start_date?: string | null;
        };
        Update: {
          archive_reason?: string | null;
          archived_at?: string | null;
          archived_by?: string | null;
          category?: Database["public"]["Enums"]["installed_equipment_category"];
          client_id?: string;
          commissioning_date?: string | null;
          created_at?: string;
          created_by?: string;
          equipment_number?: string;
          id?: string;
          installation_date?: string | null;
          location_detail?: string | null;
          manufacturer?: string | null;
          model?: string | null;
          name?: string;
          organization_id?: string;
          parent_equipment_id?: string | null;
          predecessor_equipment_id?: string | null;
          site_id?: string;
          source_number?: string | null;
          state?: Database["public"]["Enums"]["installed_equipment_state"];
          subtype?:
            | Database["public"]["Enums"]["installed_equipment_subtype"]
            | null;
          technical_notes?: string | null;
          updated_at?: string;
          updated_by?: string;
          version?: number;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
          warranty_basis?: string | null;
          warranty_end_date?: string | null;
          warranty_provider?: string | null;
          warranty_start_date?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "installed_equipment_client_fk";
            columns: ["client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "installed_equipment_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "installed_equipment_parent_fk";
            columns: [
              "parent_equipment_id",
              "organization_id",
              "client_id",
              "site_id",
            ];
            isOneToOne: false;
            referencedRelation: "installed_equipment";
            referencedColumns: [
              "id",
              "organization_id",
              "client_id",
              "site_id",
            ];
          },
          {
            foreignKeyName: "installed_equipment_predecessor_fk";
            columns: [
              "predecessor_equipment_id",
              "organization_id",
              "client_id",
              "site_id",
            ];
            isOneToOne: false;
            referencedRelation: "installed_equipment";
            referencedColumns: [
              "id",
              "organization_id",
              "client_id",
              "site_id",
            ];
          },
          {
            foreignKeyName: "installed_equipment_site_fk";
            columns: ["site_id", "client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "client_sites";
            referencedColumns: ["id", "client_id", "organization_id"];
          },
        ];
      };
      installed_equipment_event_links: {
        Row: {
          created_at: string;
          document_id: string | null;
          document_storage_path: string | null;
          document_version_number: number | null;
          event_id: string;
          id: string;
          job_id: string | null;
          organization_id: string;
          project_id: string | null;
          work_artifact_revision_id: string | null;
          work_handover_release_id: string | null;
        };
        Insert: {
          created_at?: string;
          document_id?: string | null;
          document_storage_path?: string | null;
          document_version_number?: number | null;
          event_id: string;
          id?: string;
          job_id?: string | null;
          organization_id: string;
          project_id?: string | null;
          work_artifact_revision_id?: string | null;
          work_handover_release_id?: string | null;
        };
        Update: {
          created_at?: string;
          document_id?: string | null;
          document_storage_path?: string | null;
          document_version_number?: number | null;
          event_id?: string;
          id?: string;
          job_id?: string | null;
          organization_id?: string;
          project_id?: string | null;
          work_artifact_revision_id?: string | null;
          work_handover_release_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "installed_equipment_event_lin_work_artifact_revision_id_or_fkey";
            columns: ["work_artifact_revision_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_artifact_revisions";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "installed_equipment_event_lin_work_handover_release_id_org_fkey";
            columns: ["work_handover_release_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_handover_releases";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "installed_equipment_event_link_document_id_organization_id_fkey";
            columns: ["document_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "installed_equipment_event_link_document_id_organization_id_fkey";
            columns: ["document_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "ordinary_documents";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "installed_equipment_event_links_event_id_organization_id_fkey";
            columns: ["event_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "installed_equipment_events";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "installed_equipment_event_links_job_id_organization_id_fkey";
            columns: ["job_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "installed_equipment_event_links_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "installed_equipment_event_links_project_id_organization_id_fkey";
            columns: ["project_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      installed_equipment_events: {
        Row: {
          actor_id: string;
          after_snapshot: Json;
          before_snapshot: Json | null;
          corrects_event_id: string | null;
          effective_at: string;
          equipment_id: string;
          event_type: Database["public"]["Enums"]["installed_equipment_event_type"];
          from_state:
            | Database["public"]["Enums"]["installed_equipment_state"]
            | null;
          id: string;
          idempotency_key: string;
          organization_id: string;
          reason: string | null;
          recorded_at: string;
          request_operation: string;
          site_snapshot: Json;
          to_state:
            | Database["public"]["Enums"]["installed_equipment_state"]
            | null;
        };
        Insert: {
          actor_id: string;
          after_snapshot: Json;
          before_snapshot?: Json | null;
          corrects_event_id?: string | null;
          effective_at: string;
          equipment_id: string;
          event_type: Database["public"]["Enums"]["installed_equipment_event_type"];
          from_state?:
            | Database["public"]["Enums"]["installed_equipment_state"]
            | null;
          id?: string;
          idempotency_key: string;
          organization_id: string;
          reason?: string | null;
          recorded_at?: string;
          request_operation: string;
          site_snapshot: Json;
          to_state?:
            | Database["public"]["Enums"]["installed_equipment_state"]
            | null;
        };
        Update: {
          actor_id?: string;
          after_snapshot?: Json;
          before_snapshot?: Json | null;
          corrects_event_id?: string | null;
          effective_at?: string;
          equipment_id?: string;
          event_type?: Database["public"]["Enums"]["installed_equipment_event_type"];
          from_state?:
            | Database["public"]["Enums"]["installed_equipment_state"]
            | null;
          id?: string;
          idempotency_key?: string;
          organization_id?: string;
          reason?: string | null;
          recorded_at?: string;
          request_operation?: string;
          site_snapshot?: Json;
          to_state?:
            | Database["public"]["Enums"]["installed_equipment_state"]
            | null;
        };
        Relationships: [
          {
            foreignKeyName: "installed_equipment_events_corrects_event_id_organization__fkey";
            columns: ["corrects_event_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "installed_equipment_events";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "installed_equipment_events_equipment_id_organization_id_fkey";
            columns: ["equipment_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "installed_equipment";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "installed_equipment_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      installed_equipment_identifiers: {
        Row: {
          created_at: string;
          created_by: string;
          equipment_id: string;
          id: string;
          identifier_type: Database["public"]["Enums"]["installed_equipment_identifier_type"];
          issuer: string | null;
          normalized_issuer: string | null;
          normalized_value: string | null;
          organization_id: string;
          value: string;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          equipment_id: string;
          id?: string;
          identifier_type: Database["public"]["Enums"]["installed_equipment_identifier_type"];
          issuer?: string | null;
          normalized_issuer?: string | null;
          normalized_value?: string | null;
          organization_id: string;
          value: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          equipment_id?: string;
          id?: string;
          identifier_type?: Database["public"]["Enums"]["installed_equipment_identifier_type"];
          issuer?: string | null;
          normalized_issuer?: string | null;
          normalized_value?: string | null;
          organization_id?: string;
          value?: string;
        };
        Relationships: [
          {
            foreignKeyName: "installed_equipment_identifie_equipment_id_organization_id_fkey";
            columns: ["equipment_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "installed_equipment";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "installed_equipment_identifiers_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      installed_equipment_work_links: {
        Row: {
          created_at: string;
          created_by: string;
          equipment_id: string;
          id: string;
          job_id: string | null;
          organization_id: string;
          project_id: string | null;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          equipment_id: string;
          id?: string;
          job_id?: string | null;
          organization_id: string;
          project_id?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          equipment_id?: string;
          id?: string;
          job_id?: string | null;
          organization_id?: string;
          project_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "installed_equipment_work_link_equipment_id_organization_id_fkey";
            columns: ["equipment_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "installed_equipment";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "installed_equipment_work_links_job_id_organization_id_fkey";
            columns: ["job_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "installed_equipment_work_links_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "installed_equipment_work_links_project_id_organization_id_fkey";
            columns: ["project_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      inventory_asset_instances: {
        Row: {
          asset_tag: string | null;
          assigned_to_user_id: string | null;
          created_at: string;
          current_job_id: string | null;
          current_location_id: string | null;
          id: string;
          item_id: string;
          notes: string | null;
          organization_id: string;
          purchased_at: string | null;
          serial_number: string | null;
          status: string;
          updated_at: string;
        };
        Insert: {
          asset_tag?: string | null;
          assigned_to_user_id?: string | null;
          created_at?: string;
          current_job_id?: string | null;
          current_location_id?: string | null;
          id?: string;
          item_id: string;
          notes?: string | null;
          organization_id: string;
          purchased_at?: string | null;
          serial_number?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          asset_tag?: string | null;
          assigned_to_user_id?: string | null;
          created_at?: string;
          current_job_id?: string | null;
          current_location_id?: string | null;
          id?: string;
          item_id?: string;
          notes?: string | null;
          organization_id?: string;
          purchased_at?: string | null;
          serial_number?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_asset_instances_assigned_to_user_id_fkey";
            columns: ["assigned_to_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_asset_instances_current_job_id_fkey";
            columns: ["current_job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_asset_instances_current_location_id_fkey";
            columns: ["current_location_id"];
            isOneToOne: false;
            referencedRelation: "inventory_locations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_asset_instances_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_asset_instances_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_audit_events: {
        Row: {
          actor_id: string | null;
          created_at: string;
          event_payload: Json;
          event_type: string;
          id: string;
          item_id: string | null;
          location_id: string | null;
          organization_id: string;
        };
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          event_payload?: Json;
          event_type: string;
          id?: string;
          item_id?: string | null;
          location_id?: string | null;
          organization_id: string;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          event_payload?: Json;
          event_type?: string;
          id?: string;
          item_id?: string | null;
          location_id?: string | null;
          organization_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_audit_events_actor_id_fkey";
            columns: ["actor_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_audit_events_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_audit_events_location_id_fkey";
            columns: ["location_id"];
            isOneToOne: false;
            referencedRelation: "inventory_locations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_audit_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_categories: {
        Row: {
          created_at: string;
          description: string | null;
          id: string;
          is_system_default: boolean;
          name: string;
          organization_id: string;
          sort_order: number;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          description?: string | null;
          id?: string;
          is_system_default?: boolean;
          name: string;
          organization_id: string;
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          description?: string | null;
          id?: string;
          is_system_default?: boolean;
          name?: string;
          organization_id?: string;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_categories_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_goods_receipt_lines: {
        Row: {
          id: string;
          job_material_line_id: string | null;
          location_id: string | null;
          movement_id: string | null;
          order_line_id: string;
          organization_id: string;
          position: number;
          quantity: number;
          quantity_in_base_unit: number;
          receipt_id: string;
          unit: string;
          unit_text: string | null;
        };
        Insert: {
          id?: string;
          job_material_line_id?: string | null;
          location_id?: string | null;
          movement_id?: string | null;
          order_line_id: string;
          organization_id: string;
          position: number;
          quantity: number;
          quantity_in_base_unit: number;
          receipt_id: string;
          unit: string;
          unit_text?: string | null;
        };
        Update: {
          id?: string;
          job_material_line_id?: string | null;
          location_id?: string | null;
          movement_id?: string | null;
          order_line_id?: string;
          organization_id?: string;
          position?: number;
          quantity?: number;
          quantity_in_base_unit?: number;
          receipt_id?: string;
          unit?: string;
          unit_text?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_goods_receipt_lines_job_material_line_id_organiz_fkey";
            columns: ["job_material_line_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "job_material_lines";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_goods_receipt_lines_location_id_organization_id_fkey";
            columns: ["location_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_locations";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_goods_receipt_lines_movement_id_organization_id_fkey";
            columns: ["movement_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_movements";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_goods_receipt_lines_order_line_id_fkey";
            columns: ["order_line_id"];
            isOneToOne: false;
            referencedRelation: "inventory_purchase_order_lines";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_goods_receipt_lines_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_goods_receipt_lines_receipt_id_organization_id_fkey";
            columns: ["receipt_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_goods_receipts";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      inventory_goods_receipt_originals: {
        Row: {
          created_at: string;
          document_id: string;
          organization_id: string;
          receipt_id: string;
        };
        Insert: {
          created_at?: string;
          document_id: string;
          organization_id: string;
          receipt_id: string;
        };
        Update: {
          created_at?: string;
          document_id?: string;
          organization_id?: string;
          receipt_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_goods_receipt_origin_document_id_organization_id_fkey";
            columns: ["document_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_goods_receipt_origin_document_id_organization_id_fkey";
            columns: ["document_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "ordinary_documents";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_goods_receipt_origina_receipt_id_organization_id_fkey";
            columns: ["receipt_id", "organization_id"];
            isOneToOne: true;
            referencedRelation: "inventory_goods_receipts";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_goods_receipt_originals_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_goods_receipts: {
        Row: {
          created_at: string;
          created_by: string;
          delivered_at: string;
          delivery_note_number: string | null;
          id: string;
          kommission: string | null;
          operation_id: string;
          order_id: string;
          organization_id: string;
          request: Json;
          source_id: string | null;
          source_kind: string | null;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          delivered_at: string;
          delivery_note_number?: string | null;
          id?: string;
          kommission?: string | null;
          operation_id: string;
          order_id: string;
          organization_id: string;
          request: Json;
          source_id?: string | null;
          source_kind?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          delivered_at?: string;
          delivery_note_number?: string | null;
          id?: string;
          kommission?: string | null;
          operation_id?: string;
          order_id?: string;
          organization_id?: string;
          request?: Json;
          source_id?: string | null;
          source_kind?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_goods_receipts_order_id_organization_id_fkey";
            columns: ["order_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_purchase_orders";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_goods_receipts_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_ids_baskets: {
        Row: {
          closed_at: string | null;
          closed_by: string | null;
          expires_at: string;
          failure: string | null;
          header: Json | null;
          id: string;
          job_id: string | null;
          line_count: number | null;
          lines: Json | null;
          location_id: string | null;
          opened_at: string;
          opened_by: string;
          order_id: string | null;
          organization_id: string;
          project_id: string | null;
          received_at: string | null;
          return_flag_missing: boolean | null;
          return_kind: string | null;
          state: string;
          supplier_id: string;
          token_hash: string;
          wholesaler_key: string;
        };
        Insert: {
          closed_at?: string | null;
          closed_by?: string | null;
          expires_at: string;
          failure?: string | null;
          header?: Json | null;
          id?: string;
          job_id?: string | null;
          line_count?: number | null;
          lines?: Json | null;
          location_id?: string | null;
          opened_at?: string;
          opened_by: string;
          order_id?: string | null;
          organization_id: string;
          project_id?: string | null;
          received_at?: string | null;
          return_flag_missing?: boolean | null;
          return_kind?: string | null;
          state?: string;
          supplier_id: string;
          token_hash: string;
          wholesaler_key: string;
        };
        Update: {
          closed_at?: string | null;
          closed_by?: string | null;
          expires_at?: string;
          failure?: string | null;
          header?: Json | null;
          id?: string;
          job_id?: string | null;
          line_count?: number | null;
          lines?: Json | null;
          location_id?: string | null;
          opened_at?: string;
          opened_by?: string;
          order_id?: string | null;
          organization_id?: string;
          project_id?: string | null;
          received_at?: string | null;
          return_flag_missing?: boolean | null;
          return_kind?: string | null;
          state?: string;
          supplier_id?: string;
          token_hash?: string;
          wholesaler_key?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_ids_baskets_job_id_organization_id_fkey";
            columns: ["job_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_ids_baskets_location_id_organization_id_fkey";
            columns: ["location_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_locations";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_ids_baskets_order_fkey";
            columns: ["order_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_purchase_orders";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_ids_baskets_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_ids_baskets_project_id_organization_id_fkey";
            columns: ["project_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_ids_baskets_supplier_id_organization_id_fkey";
            columns: ["supplier_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_suppliers";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      inventory_import_batches: {
        Row: {
          booked_by: string | null;
          column_mapping: Json;
          completed_at: string | null;
          content_hash: string | null;
          created_at: string;
          created_by: string | null;
          failed_count: number;
          file_name: string;
          id: string;
          imported_count: number;
          mode: string;
          organization_id: string;
          prices_previewed: boolean;
          result_payload: Json | null;
          row_count: number;
          staged_rows: Json | null;
          status: string;
        };
        Insert: {
          booked_by?: string | null;
          column_mapping?: Json;
          completed_at?: string | null;
          content_hash?: string | null;
          created_at?: string;
          created_by?: string | null;
          failed_count?: number;
          file_name: string;
          id?: string;
          imported_count?: number;
          mode?: string;
          organization_id: string;
          prices_previewed?: boolean;
          result_payload?: Json | null;
          row_count?: number;
          staged_rows?: Json | null;
          status?: string;
        };
        Update: {
          booked_by?: string | null;
          column_mapping?: Json;
          completed_at?: string | null;
          content_hash?: string | null;
          created_at?: string;
          created_by?: string | null;
          failed_count?: number;
          file_name?: string;
          id?: string;
          imported_count?: number;
          mode?: string;
          organization_id?: string;
          prices_previewed?: boolean;
          result_payload?: Json | null;
          row_count?: number;
          staged_rows?: Json | null;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_import_batches_booked_by_fkey";
            columns: ["booked_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_import_batches_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_import_batches_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_item_barcodes: {
        Row: {
          barcode_type: string;
          barcode_value: string;
          created_at: string;
          id: string;
          is_primary: boolean;
          item_id: string;
          organization_id: string;
        };
        Insert: {
          barcode_type?: string;
          barcode_value: string;
          created_at?: string;
          id?: string;
          is_primary?: boolean;
          item_id: string;
          organization_id: string;
        };
        Update: {
          barcode_type?: string;
          barcode_value?: string;
          created_at?: string;
          id?: string;
          is_primary?: boolean;
          item_id?: string;
          organization_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_item_barcodes_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_item_barcodes_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_item_prices: {
        Row: {
          amount_cents: number;
          created_at: string;
          created_by: string | null;
          id: string;
          item_id: string;
          kind: string;
          organization_id: string;
          price_quantity: number;
          source: string;
          unit: string;
          valid_from: string;
        };
        Insert: {
          amount_cents: number;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          item_id: string;
          kind: string;
          organization_id: string;
          price_quantity: number;
          source: string;
          unit: string;
          valid_from: string;
        };
        Update: {
          amount_cents?: number;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          item_id?: string;
          kind?: string;
          organization_id?: string;
          price_quantity?: number;
          source?: string;
          unit?: string;
          valid_from?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_item_prices_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_item_prices_item_fk";
            columns: ["item_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_item_prices_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_item_suppliers: {
        Row: {
          base_quantity: number;
          created_at: string;
          id: string;
          is_preferred: boolean;
          item_id: string;
          organization_id: string;
          pack_quantity: number;
          purchase_unit: string | null;
          supplier_article_number: string | null;
          supplier_id: string;
        };
        Insert: {
          base_quantity?: number;
          created_at?: string;
          id?: string;
          is_preferred?: boolean;
          item_id: string;
          organization_id: string;
          pack_quantity?: number;
          purchase_unit?: string | null;
          supplier_article_number?: string | null;
          supplier_id: string;
        };
        Update: {
          base_quantity?: number;
          created_at?: string;
          id?: string;
          is_preferred?: boolean;
          item_id?: string;
          organization_id?: string;
          pack_quantity?: number;
          purchase_unit?: string | null;
          supplier_article_number?: string | null;
          supplier_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_item_suppliers_item_fk";
            columns: ["item_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_item_suppliers_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_item_suppliers_supplier_fk";
            columns: ["supplier_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_suppliers";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      inventory_items: {
        Row: {
          category_id: string | null;
          created_at: string;
          created_by: string | null;
          currency_code: string;
          description: string | null;
          global_minimum_stock: number;
          global_target_stock: number | null;
          id: string;
          internal_sku: string | null;
          is_active: boolean;
          is_billable: boolean;
          item_type: string;
          manufacturer: string | null;
          name: string;
          notes: string | null;
          organization_id: string;
          purchase_price_cents: number | null;
          sale_price_cents: number | null;
          supplier_article_number: string | null;
          supplier_id: string | null;
          tax_rate_basis_points: number;
          track_individual_assets: boolean;
          track_quantity: boolean;
          unit: string;
          updated_at: string;
        };
        Insert: {
          category_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency_code?: string;
          description?: string | null;
          global_minimum_stock?: number;
          global_target_stock?: number | null;
          id?: string;
          internal_sku?: string | null;
          is_active?: boolean;
          is_billable?: boolean;
          item_type?: string;
          manufacturer?: string | null;
          name: string;
          notes?: string | null;
          organization_id: string;
          purchase_price_cents?: number | null;
          sale_price_cents?: number | null;
          supplier_article_number?: string | null;
          supplier_id?: string | null;
          tax_rate_basis_points?: number;
          track_individual_assets?: boolean;
          track_quantity?: boolean;
          unit?: string;
          updated_at?: string;
        };
        Update: {
          category_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency_code?: string;
          description?: string | null;
          global_minimum_stock?: number;
          global_target_stock?: number | null;
          id?: string;
          internal_sku?: string | null;
          is_active?: boolean;
          is_billable?: boolean;
          item_type?: string;
          manufacturer?: string | null;
          name?: string;
          notes?: string | null;
          organization_id?: string;
          purchase_price_cents?: number | null;
          sale_price_cents?: number | null;
          supplier_article_number?: string | null;
          supplier_id?: string | null;
          tax_rate_basis_points?: number;
          track_individual_assets?: boolean;
          track_quantity?: boolean;
          unit?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_items_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "inventory_categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_items_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_items_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_items_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "inventory_suppliers";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_locations: {
        Row: {
          created_at: string;
          created_by: string | null;
          description: string | null;
          id: string;
          is_active: boolean;
          location_type: string;
          name: string;
          organization_id: string;
          parent_location_id: string | null;
          sort_order: number;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          id?: string;
          is_active?: boolean;
          location_type?: string;
          name: string;
          organization_id: string;
          parent_location_id?: string | null;
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          id?: string;
          is_active?: boolean;
          location_type?: string;
          name?: string;
          organization_id?: string;
          parent_location_id?: string | null;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_locations_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_locations_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_locations_parent_location_id_fkey";
            columns: ["parent_location_id"];
            isOneToOne: false;
            referencedRelation: "inventory_locations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_movements: {
        Row: {
          actor_id: string | null;
          created_at: string;
          id: string;
          import_batch_id: string | null;
          item_id: string;
          job_id: string | null;
          job_material_line_id: string | null;
          location_id: string;
          movement_type: string;
          operation_id: string | null;
          organization_id: string;
          project_id: string | null;
          quantity_after: number;
          quantity_before: number;
          quantity_delta: number;
          reason: string | null;
          stock_count_id: string | null;
          transfer_id: string | null;
        };
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          id?: string;
          import_batch_id?: string | null;
          item_id: string;
          job_id?: string | null;
          job_material_line_id?: string | null;
          location_id: string;
          movement_type: string;
          operation_id?: string | null;
          organization_id: string;
          project_id?: string | null;
          quantity_after: number;
          quantity_before: number;
          quantity_delta: number;
          reason?: string | null;
          stock_count_id?: string | null;
          transfer_id?: string | null;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          id?: string;
          import_batch_id?: string | null;
          item_id?: string;
          job_id?: string | null;
          job_material_line_id?: string | null;
          location_id?: string;
          movement_type?: string;
          operation_id?: string | null;
          organization_id?: string;
          project_id?: string | null;
          quantity_after?: number;
          quantity_before?: number;
          quantity_delta?: number;
          reason?: string | null;
          stock_count_id?: string | null;
          transfer_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_movements_actor_id_fkey";
            columns: ["actor_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_movements_import_batch_id_fkey";
            columns: ["import_batch_id"];
            isOneToOne: false;
            referencedRelation: "inventory_import_batches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_movements_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_movements_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_movements_job_material_line_id_fkey";
            columns: ["job_material_line_id"];
            isOneToOne: false;
            referencedRelation: "job_material_lines";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_movements_location_id_fkey";
            columns: ["location_id"];
            isOneToOne: false;
            referencedRelation: "inventory_locations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_movements_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_movements_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_movements_stock_count_fkey";
            columns: ["stock_count_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_stock_counts";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      inventory_page_signals: {
        Row: {
          id: string;
          organization_id: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_page_signals_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_purchase_order_lines: {
        Row: {
          base_unit: string | null;
          created_at: string;
          id: string;
          item_id: string | null;
          order_id: string;
          organization_id: string;
          position: number;
          price_cents: number | null;
          price_quantity: number;
          quantity: number;
          quantity_in_base_unit: number | null;
          received_quantity_in_base_unit: number;
          short_text: string;
          supplier_article_number: string | null;
          unit: string | null;
          unit_text: string;
        };
        Insert: {
          base_unit?: string | null;
          created_at?: string;
          id?: string;
          item_id?: string | null;
          order_id: string;
          organization_id: string;
          position: number;
          price_cents?: number | null;
          price_quantity?: number;
          quantity: number;
          quantity_in_base_unit?: number | null;
          received_quantity_in_base_unit?: number;
          short_text: string;
          supplier_article_number?: string | null;
          unit?: string | null;
          unit_text: string;
        };
        Update: {
          base_unit?: string | null;
          created_at?: string;
          id?: string;
          item_id?: string | null;
          order_id?: string;
          organization_id?: string;
          position?: number;
          price_cents?: number | null;
          price_quantity?: number;
          quantity?: number;
          quantity_in_base_unit?: number | null;
          received_quantity_in_base_unit?: number;
          short_text?: string;
          supplier_article_number?: string | null;
          unit?: string | null;
          unit_text?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_purchase_order_lines_item_id_organization_id_fkey";
            columns: ["item_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_purchase_order_lines_order_id_organization_id_fkey";
            columns: ["order_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_purchase_orders";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_purchase_order_lines_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_purchase_orders: {
        Row: {
          cancelled_at: string | null;
          cancelled_by: string | null;
          created_at: string;
          created_by: string;
          id: string;
          job_id: string | null;
          kommission: string | null;
          location_id: string | null;
          operation_id: string;
          organization_id: string;
          project_id: string | null;
          request: Json;
          state: string;
          supplier_id: string;
          supplier_order_number: string | null;
          updated_at: string;
        };
        Insert: {
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          created_by: string;
          id?: string;
          job_id?: string | null;
          kommission?: string | null;
          location_id?: string | null;
          operation_id: string;
          organization_id: string;
          project_id?: string | null;
          request: Json;
          state: string;
          supplier_id: string;
          supplier_order_number?: string | null;
          updated_at?: string;
        };
        Update: {
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          created_by?: string;
          id?: string;
          job_id?: string | null;
          kommission?: string | null;
          location_id?: string | null;
          operation_id?: string;
          organization_id?: string;
          project_id?: string | null;
          request?: Json;
          state?: string;
          supplier_id?: string;
          supplier_order_number?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_purchase_orders_job_id_organization_id_fkey";
            columns: ["job_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_purchase_orders_location_id_organization_id_fkey";
            columns: ["location_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_locations";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_purchase_orders_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_purchase_orders_project_id_organization_id_fkey";
            columns: ["project_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_purchase_orders_supplier_id_organization_id_fkey";
            columns: ["supplier_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_suppliers";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      inventory_reservation_events: {
        Row: {
          actor_id: string | null;
          created_at: string;
          id: string;
          item_id: string;
          job_material_line_id: string;
          kind: string;
          location_id: string;
          movement_id: string | null;
          organization_id: string;
          quantity_after: number;
          quantity_delta: number;
          sequence: number;
        };
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          id?: string;
          item_id: string;
          job_material_line_id: string;
          kind: string;
          location_id: string;
          movement_id?: string | null;
          organization_id: string;
          quantity_after: number;
          quantity_delta: number;
          sequence?: never;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          id?: string;
          item_id?: string;
          job_material_line_id?: string;
          kind?: string;
          location_id?: string;
          movement_id?: string | null;
          organization_id?: string;
          quantity_after?: number;
          quantity_delta?: number;
          sequence?: never;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_reservation_events_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_reservation_events_location_id_fkey";
            columns: ["location_id"];
            isOneToOne: false;
            referencedRelation: "inventory_locations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_reservation_events_movement_id_fkey";
            columns: ["movement_id"];
            isOneToOne: false;
            referencedRelation: "inventory_movements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_reservation_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_reservations: {
        Row: {
          id: string;
          item_id: string;
          job_material_line_id: string;
          location_id: string;
          organization_id: string;
          quantity: number;
          reserved_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          item_id: string;
          job_material_line_id: string;
          location_id: string;
          organization_id: string;
          quantity: number;
          reserved_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          item_id?: string;
          job_material_line_id?: string;
          location_id?: string;
          organization_id?: string;
          quantity?: number;
          reserved_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_reservations_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_reservations_job_material_line_id_fkey";
            columns: ["job_material_line_id"];
            isOneToOne: false;
            referencedRelation: "job_material_lines";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_reservations_location_id_fkey";
            columns: ["location_id"];
            isOneToOne: false;
            referencedRelation: "inventory_locations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_reservations_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_stock_count_lines: {
        Row: {
          counted_quantity: number | null;
          counted_unit: string | null;
          created_at: string;
          id: string;
          item_id: string;
          organization_id: string;
          reviewed_on_hand: number | null;
          stock_count_id: string;
          updated_at: string;
        };
        Insert: {
          counted_quantity?: number | null;
          counted_unit?: string | null;
          created_at?: string;
          id?: string;
          item_id: string;
          organization_id: string;
          reviewed_on_hand?: number | null;
          stock_count_id: string;
          updated_at?: string;
        };
        Update: {
          counted_quantity?: number | null;
          counted_unit?: string | null;
          created_at?: string;
          id?: string;
          item_id?: string;
          organization_id?: string;
          reviewed_on_hand?: number | null;
          stock_count_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_stock_count_lines_count_fkey";
            columns: ["stock_count_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_stock_counts";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_stock_count_lines_item_fkey";
            columns: ["item_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_stock_count_lines_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_stock_counts: {
        Row: {
          booked_at: string | null;
          booked_by: string | null;
          created_at: string;
          id: string;
          location_id: string;
          organization_id: string;
          reviewed_revision: number | null;
          revision: number;
          started_by: string | null;
          status: string;
          updated_at: string;
        };
        Insert: {
          booked_at?: string | null;
          booked_by?: string | null;
          created_at?: string;
          id?: string;
          location_id: string;
          organization_id: string;
          reviewed_revision?: number | null;
          revision?: number;
          started_by?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          booked_at?: string | null;
          booked_by?: string | null;
          created_at?: string;
          id?: string;
          location_id?: string;
          organization_id?: string;
          reviewed_revision?: number | null;
          revision?: number;
          started_by?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_stock_counts_booked_by_fkey";
            columns: ["booked_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_stock_counts_location_fkey";
            columns: ["location_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_locations";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_stock_counts_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_stock_counts_started_by_fkey";
            columns: ["started_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_stock_levels: {
        Row: {
          id: string;
          item_id: string;
          location_id: string;
          organization_id: string;
          quantity_on_hand: number;
          updated_at: string;
        };
        Insert: {
          id?: string;
          item_id: string;
          location_id: string;
          organization_id: string;
          quantity_on_hand?: number;
          updated_at?: string;
        };
        Update: {
          id?: string;
          item_id?: string;
          location_id?: string;
          organization_id?: string;
          quantity_on_hand?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_stock_levels_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_stock_levels_location_id_fkey";
            columns: ["location_id"];
            isOneToOne: false;
            referencedRelation: "inventory_locations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_stock_levels_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_supplier_catalog_articles: {
        Row: {
          article_number: string;
          delivery_date: string | null;
          ean: string | null;
          id: string;
          import_id: string;
          main_product_group: string | null;
          matchcode: string | null;
          name: string;
          name_addition: string;
          organization_id: string;
          price_cents: number | null;
          price_kind: string | null;
          price_quantity: number;
          product_group: string | null;
          rebate_group: string | null;
          search_text: string | null;
          supplier_id: string;
          unit: string;
          unit_text: string;
          updated_at: string;
        };
        Insert: {
          article_number: string;
          delivery_date?: string | null;
          ean?: string | null;
          id?: string;
          import_id: string;
          main_product_group?: string | null;
          matchcode?: string | null;
          name: string;
          name_addition?: string;
          organization_id: string;
          price_cents?: number | null;
          price_kind?: string | null;
          price_quantity: number;
          product_group?: string | null;
          rebate_group?: string | null;
          search_text?: string | null;
          supplier_id: string;
          unit: string;
          unit_text: string;
          updated_at?: string;
        };
        Update: {
          article_number?: string;
          delivery_date?: string | null;
          ean?: string | null;
          id?: string;
          import_id?: string;
          main_product_group?: string | null;
          matchcode?: string | null;
          name?: string;
          name_addition?: string;
          organization_id?: string;
          price_cents?: number | null;
          price_kind?: string | null;
          price_quantity?: number;
          product_group?: string | null;
          rebate_group?: string | null;
          search_text?: string | null;
          supplier_id?: string;
          unit?: string;
          unit_text?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_supplier_catalog_articles_import_fk";
            columns: ["import_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_supplier_catalog_imports";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_supplier_catalog_articles_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_supplier_catalog_articles_supplier_fk";
            columns: ["supplier_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_suppliers";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      inventory_supplier_catalog_import_lines: {
        Row: {
          article_number: string | null;
          ean: string | null;
          file_name: string;
          import_id: string;
          kind: string;
          line_number: number;
          main_product_group: string | null;
          matchcode: string | null;
          name: string | null;
          name_addition: string | null;
          ordinal: number;
          organization_id: string;
          price_cents: number | null;
          price_kind: string | null;
          price_quantity: number | null;
          product_group: string | null;
          reason: string | null;
          reason_code: string | null;
          rebate_group: string | null;
          unit_text: string | null;
        };
        Insert: {
          article_number?: string | null;
          ean?: string | null;
          file_name: string;
          import_id: string;
          kind: string;
          line_number: number;
          main_product_group?: string | null;
          matchcode?: string | null;
          name?: string | null;
          name_addition?: string | null;
          ordinal: number;
          organization_id: string;
          price_cents?: number | null;
          price_kind?: string | null;
          price_quantity?: number | null;
          product_group?: string | null;
          reason?: string | null;
          reason_code?: string | null;
          rebate_group?: string | null;
          unit_text?: string | null;
        };
        Update: {
          article_number?: string | null;
          ean?: string | null;
          file_name?: string;
          import_id?: string;
          kind?: string;
          line_number?: number;
          main_product_group?: string | null;
          matchcode?: string | null;
          name?: string | null;
          name_addition?: string | null;
          ordinal?: number;
          organization_id?: string;
          price_cents?: number | null;
          price_kind?: string | null;
          price_quantity?: number | null;
          product_group?: string | null;
          reason?: string | null;
          reason_code?: string | null;
          rebate_group?: string | null;
          unit_text?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_supplier_catalog_import_lines_import_fk";
            columns: ["import_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_supplier_catalog_imports";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      inventory_supplier_catalog_imports: {
        Row: {
          confirmed_at: string | null;
          confirmed_by: string | null;
          content_hash: string;
          created_at: string;
          created_by: string | null;
          currency: string | null;
          delivery_date: string | null;
          file_names: string[];
          format_version: string | null;
          id: string;
          organization_id: string;
          rebate_groups: Json;
          rebates: Json | null;
          result: Json | null;
          skipped: Json;
          source: string;
          status: string;
          supplier_id: string;
          supplier_text: string | null;
          unit_mapping: Json | null;
        };
        Insert: {
          confirmed_at?: string | null;
          confirmed_by?: string | null;
          content_hash: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string | null;
          delivery_date?: string | null;
          file_names: string[];
          format_version?: string | null;
          id?: string;
          organization_id: string;
          rebate_groups?: Json;
          rebates?: Json | null;
          result?: Json | null;
          skipped?: Json;
          source?: string;
          status?: string;
          supplier_id: string;
          supplier_text?: string | null;
          unit_mapping?: Json | null;
        };
        Update: {
          confirmed_at?: string | null;
          confirmed_by?: string | null;
          content_hash?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string | null;
          delivery_date?: string | null;
          file_names?: string[];
          format_version?: string | null;
          id?: string;
          organization_id?: string;
          rebate_groups?: Json;
          rebates?: Json | null;
          result?: Json | null;
          skipped?: Json;
          source?: string;
          status?: string;
          supplier_id?: string;
          supplier_text?: string | null;
          unit_mapping?: Json | null;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_supplier_catalog_imports_confirmed_by_fkey";
            columns: ["confirmed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_supplier_catalog_imports_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_supplier_catalog_imports_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_supplier_catalog_imports_supplier_fk";
            columns: ["supplier_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_suppliers";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      inventory_supplier_connection_signals: {
        Row: {
          id: string;
          organization_id: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_supplier_connection_signals_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_supplier_connections: {
        Row: {
          client_secret_ciphertext: string | null;
          client_secret_key_version: number | null;
          client_secret_set_at: string | null;
          client_secret_set_by: string | null;
          created_at: string;
          customer_number: string | null;
          id: string;
          organization_id: string;
          password_ciphertext: string | null;
          password_key_version: number | null;
          password_set_at: string | null;
          password_set_by: string | null;
          supplier_id: string;
          updated_at: string;
          user_name: string;
          wholesaler_key: string;
        };
        Insert: {
          client_secret_ciphertext?: string | null;
          client_secret_key_version?: number | null;
          client_secret_set_at?: string | null;
          client_secret_set_by?: string | null;
          created_at?: string;
          customer_number?: string | null;
          id?: string;
          organization_id: string;
          password_ciphertext?: string | null;
          password_key_version?: number | null;
          password_set_at?: string | null;
          password_set_by?: string | null;
          supplier_id: string;
          updated_at?: string;
          user_name: string;
          wholesaler_key: string;
        };
        Update: {
          client_secret_ciphertext?: string | null;
          client_secret_key_version?: number | null;
          client_secret_set_at?: string | null;
          client_secret_set_by?: string | null;
          created_at?: string;
          customer_number?: string | null;
          id?: string;
          organization_id?: string;
          password_ciphertext?: string | null;
          password_key_version?: number | null;
          password_set_at?: string | null;
          password_set_by?: string | null;
          supplier_id?: string;
          updated_at?: string;
          user_name?: string;
          wholesaler_key?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_supplier_connections_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_supplier_connections_supplier_id_organization_id_fkey";
            columns: ["supplier_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_suppliers";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      inventory_supplier_rebate_groups: {
        Row: {
          discount: Json;
          id: string;
          import_id: string;
          organization_id: string;
          rebate_group: string;
          supplier_id: string;
          text: string;
          updated_at: string;
        };
        Insert: {
          discount: Json;
          id?: string;
          import_id: string;
          organization_id: string;
          rebate_group: string;
          supplier_id: string;
          text?: string;
          updated_at?: string;
        };
        Update: {
          discount?: Json;
          id?: string;
          import_id?: string;
          organization_id?: string;
          rebate_group?: string;
          supplier_id?: string;
          text?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_supplier_rebate_groups_import_fk";
            columns: ["import_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_supplier_catalog_imports";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_supplier_rebate_groups_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_supplier_rebate_groups_supplier_fk";
            columns: ["supplier_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_suppliers";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      inventory_supplier_rebates: {
        Row: {
          id: string;
          organization_id: string;
          rebate_basis_points: number;
          rebate_group: string;
          supplier_id: string;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          rebate_basis_points: number;
          rebate_group: string;
          supplier_id: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          rebate_basis_points?: number;
          rebate_group?: string;
          supplier_id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_supplier_rebates_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_supplier_rebates_supplier_fk";
            columns: ["supplier_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_suppliers";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_supplier_rebates_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_suppliers: {
        Row: {
          created_at: string;
          customer_number: string | null;
          email: string | null;
          id: string;
          name: string;
          notes: string | null;
          organization_id: string;
          phone: string | null;
          updated_at: string;
          website: string | null;
        };
        Insert: {
          created_at?: string;
          customer_number?: string | null;
          email?: string | null;
          id?: string;
          name: string;
          notes?: string | null;
          organization_id: string;
          phone?: string | null;
          updated_at?: string;
          website?: string | null;
        };
        Update: {
          created_at?: string;
          customer_number?: string | null;
          email?: string | null;
          id?: string;
          name?: string;
          notes?: string | null;
          organization_id?: string;
          phone?: string | null;
          updated_at?: string;
          website?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_suppliers_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      invoice_allowances: {
        Row: {
          amount_cents: number;
          basis_cents: number;
          id: string;
          invoice_id: string;
          organization_id: string;
          percent_basis_points: number;
          reason: string;
          reason_code: string;
          tax_category: string;
          tax_rate_basis_points: number;
        };
        Insert: {
          amount_cents: number;
          basis_cents: number;
          id?: string;
          invoice_id: string;
          organization_id: string;
          percent_basis_points: number;
          reason: string;
          reason_code: string;
          tax_category: string;
          tax_rate_basis_points: number;
        };
        Update: {
          amount_cents?: number;
          basis_cents?: number;
          id?: string;
          invoice_id?: string;
          organization_id?: string;
          percent_basis_points?: number;
          reason?: string;
          reason_code?: string;
          tax_category?: string;
          tax_rate_basis_points?: number;
        };
        Relationships: [
          {
            foreignKeyName: "invoice_allowances_invoice_fk";
            columns: ["invoice_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "invoices";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "invoice_allowances_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      invoice_deductions: {
        Row: {
          deducted_invoice_id: string;
          id: string;
          invoice_id: string;
          invoice_number: string;
          issue_date: string;
          kind: string;
          net_cents: number;
          organization_id: string;
          tax_category: string;
          tax_cents: number;
          tax_rate_basis_points: number;
        };
        Insert: {
          deducted_invoice_id: string;
          id?: string;
          invoice_id: string;
          invoice_number: string;
          issue_date: string;
          kind: string;
          net_cents: number;
          organization_id: string;
          tax_category: string;
          tax_cents: number;
          tax_rate_basis_points: number;
        };
        Update: {
          deducted_invoice_id?: string;
          id?: string;
          invoice_id?: string;
          invoice_number?: string;
          issue_date?: string;
          kind?: string;
          net_cents?: number;
          organization_id?: string;
          tax_category?: string;
          tax_cents?: number;
          tax_rate_basis_points?: number;
        };
        Relationships: [
          {
            foreignKeyName: "invoice_deductions_deducted_fk";
            columns: ["deducted_invoice_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "invoices";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "invoice_deductions_invoice_fk";
            columns: ["invoice_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "invoices";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "invoice_deductions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      invoice_events: {
        Row: {
          actor_id: string | null;
          attempt_key: string;
          created_at: string;
          event_type: string;
          id: string;
          invoice_id: string;
          organization_id: string;
          payload: Json;
          status: string;
          version: number;
        };
        Insert: {
          actor_id?: string | null;
          attempt_key: string;
          created_at?: string;
          event_type: string;
          id?: string;
          invoice_id: string;
          organization_id: string;
          payload?: Json;
          status: string;
          version: number;
        };
        Update: {
          actor_id?: string | null;
          attempt_key?: string;
          created_at?: string;
          event_type?: string;
          id?: string;
          invoice_id?: string;
          organization_id?: string;
          payload?: Json;
          status?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "invoice_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      invoice_kind_series: {
        Row: {
          kind: string;
          organization_id: string;
          series_id: string;
        };
        Insert: {
          kind: string;
          organization_id: string;
          series_id: string;
        };
        Update: {
          kind?: string;
          organization_id?: string;
          series_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "invoice_kind_series_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "invoice_kind_series_series_fk";
            columns: ["series_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "invoice_number_series";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      invoice_lines: {
        Row: {
          billing_position_id: string | null;
          description: string;
          id: string;
          invoice_id: string;
          item_id: string | null;
          leistung_id: string | null;
          name: string;
          net_cents: number;
          organization_id: string;
          position: number;
          price_quantity: number;
          quantity: number;
          tax_category: string;
          tax_rate_basis_points: number;
          unit: string;
          unit_price_cents: number;
        };
        Insert: {
          billing_position_id?: string | null;
          description?: string;
          id?: string;
          invoice_id: string;
          item_id?: string | null;
          leistung_id?: string | null;
          name: string;
          net_cents: number;
          organization_id: string;
          position: number;
          price_quantity?: number;
          quantity: number;
          tax_category: string;
          tax_rate_basis_points: number;
          unit: string;
          unit_price_cents: number;
        };
        Update: {
          billing_position_id?: string | null;
          description?: string;
          id?: string;
          invoice_id?: string;
          item_id?: string | null;
          leistung_id?: string | null;
          name?: string;
          net_cents?: number;
          organization_id?: string;
          position?: number;
          price_quantity?: number;
          quantity?: number;
          tax_category?: string;
          tax_rate_basis_points?: number;
          unit?: string;
          unit_price_cents?: number;
        };
        Relationships: [
          {
            foreignKeyName: "invoice_lines_invoice_fk";
            columns: ["invoice_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "invoices";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "invoice_lines_item_fk";
            columns: ["item_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "invoice_lines_leistung_fk";
            columns: ["leistung_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "leistungen";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "invoice_lines_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      invoice_number_series: {
        Row: {
          active: boolean;
          created_at: string;
          created_by: string | null;
          first_issued_at: string | null;
          id: string;
          name: string;
          next_number: number;
          number_min_digits: number;
          number_prefix: string;
          number_with_year: boolean;
          number_year: number | null;
          organization_id: string;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        Insert: {
          active?: boolean;
          created_at?: string;
          created_by?: string | null;
          first_issued_at?: string | null;
          id?: string;
          name: string;
          next_number?: number;
          number_min_digits?: number;
          number_prefix?: string;
          number_with_year?: boolean;
          number_year?: number | null;
          organization_id: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Update: {
          active?: boolean;
          created_at?: string;
          created_by?: string | null;
          first_issued_at?: string | null;
          id?: string;
          name?: string;
          next_number?: number;
          number_min_digits?: number;
          number_prefix?: string;
          number_with_year?: boolean;
          number_year?: number | null;
          organization_id?: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "invoice_number_series_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      invoice_settings: {
        Row: {
          discount_basis_points: number | null;
          discount_days: number | null;
          first_issued_at: string | null;
          next_number: number;
          number_min_digits: number;
          number_prefix: string;
          number_with_year: boolean;
          number_year: number | null;
          organization_id: string;
          payment_due_days: number;
          release_required: boolean;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        Insert: {
          discount_basis_points?: number | null;
          discount_days?: number | null;
          first_issued_at?: string | null;
          next_number?: number;
          number_min_digits?: number;
          number_prefix?: string;
          number_with_year?: boolean;
          number_year?: number | null;
          organization_id: string;
          payment_due_days?: number;
          release_required?: boolean;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Update: {
          discount_basis_points?: number | null;
          discount_days?: number | null;
          first_issued_at?: string | null;
          next_number?: number;
          number_min_digits?: number;
          number_prefix?: string;
          number_with_year?: boolean;
          number_year?: number | null;
          organization_id?: string;
          payment_due_days?: number;
          release_required?: boolean;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "invoice_settings_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      invoices: {
        Row: {
          buyer_reference: string;
          cancellation_reason: string | null;
          cancels_invoice_id: string | null;
          client_id: string;
          closing_text: string;
          corrects_invoice_id: string | null;
          created_at: string;
          created_by: string | null;
          discount_basis_points: number | null;
          discount_days: number | null;
          gross_cents: number;
          id: string;
          invoice_number: string | null;
          issue_date: string | null;
          issue_snapshot: Json | null;
          issued_at: string | null;
          issued_by: string | null;
          job_id: string | null;
          kind: string;
          line_net_cents: number;
          logo_storage_path: string | null;
          opening_text: string;
          order_reference: string;
          organization_id: string;
          original_document_id: string | null;
          payment_due_days: number;
          prepayment_skonto_removed: boolean;
          project_id: string | null;
          recipient_client_id: string;
          series_id: string | null;
          service_case_id: string | null;
          service_end: string | null;
          service_start: string | null;
          stationery_first_storage_path: string | null;
          stationery_following_storage_path: string | null;
          status: string;
          submitted_at: string | null;
          tax_cents: number;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        Insert: {
          buyer_reference?: string;
          cancellation_reason?: string | null;
          cancels_invoice_id?: string | null;
          client_id: string;
          closing_text?: string;
          corrects_invoice_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          discount_basis_points?: number | null;
          discount_days?: number | null;
          gross_cents?: number;
          id?: string;
          invoice_number?: string | null;
          issue_date?: string | null;
          issue_snapshot?: Json | null;
          issued_at?: string | null;
          issued_by?: string | null;
          job_id?: string | null;
          kind?: string;
          line_net_cents?: number;
          logo_storage_path?: string | null;
          opening_text?: string;
          order_reference?: string;
          organization_id: string;
          original_document_id?: string | null;
          payment_due_days?: number;
          prepayment_skonto_removed?: boolean;
          project_id?: string | null;
          recipient_client_id: string;
          series_id?: string | null;
          service_case_id?: string | null;
          service_end?: string | null;
          service_start?: string | null;
          stationery_first_storage_path?: string | null;
          stationery_following_storage_path?: string | null;
          status?: string;
          submitted_at?: string | null;
          tax_cents?: number;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Update: {
          buyer_reference?: string;
          cancellation_reason?: string | null;
          cancels_invoice_id?: string | null;
          client_id?: string;
          closing_text?: string;
          corrects_invoice_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          discount_basis_points?: number | null;
          discount_days?: number | null;
          gross_cents?: number;
          id?: string;
          invoice_number?: string | null;
          issue_date?: string | null;
          issue_snapshot?: Json | null;
          issued_at?: string | null;
          issued_by?: string | null;
          job_id?: string | null;
          kind?: string;
          line_net_cents?: number;
          logo_storage_path?: string | null;
          opening_text?: string;
          order_reference?: string;
          organization_id?: string;
          original_document_id?: string | null;
          payment_due_days?: number;
          prepayment_skonto_removed?: boolean;
          project_id?: string | null;
          recipient_client_id?: string;
          series_id?: string | null;
          service_case_id?: string | null;
          service_end?: string | null;
          service_start?: string | null;
          stationery_first_storage_path?: string | null;
          stationery_following_storage_path?: string | null;
          status?: string;
          submitted_at?: string | null;
          tax_cents?: number;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "invoices_cancels_fk";
            columns: ["cancels_invoice_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "invoices";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "invoices_client_fk";
            columns: ["client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "invoices_corrects_fk";
            columns: ["corrects_invoice_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "invoices";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "invoices_job_fk";
            columns: ["job_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "invoices_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "invoices_original_fk";
            columns: ["original_document_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "invoices_original_fk";
            columns: ["original_document_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "ordinary_documents";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "invoices_project_fk";
            columns: ["project_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "invoices_recipient_fk";
            columns: ["recipient_client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "invoices_series_fk";
            columns: ["series_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "invoice_number_series";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "invoices_service_case_fk";
            columns: ["service_case_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "service_cases";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      job_assignments: {
        Row: {
          assigned_at: string;
          assigned_by: string;
          id: string;
          job_id: string;
          organization_id: string;
          user_id: string;
        };
        Insert: {
          assigned_at?: string;
          assigned_by: string;
          id?: string;
          job_id: string;
          organization_id: string;
          user_id: string;
        };
        Update: {
          assigned_at?: string;
          assigned_by?: string;
          id?: string;
          job_id?: string;
          organization_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "job_assignments_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_assignments_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_assignments_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      job_capability_requirement_origins: {
        Row: {
          created_at: string;
          id: string;
          organization_id: string;
          requirement_id: string;
          source_work_template_requirement_id: string;
          work_template_application_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          organization_id: string;
          requirement_id: string;
          source_work_template_requirement_id: string;
          work_template_application_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          organization_id?: string;
          requirement_id?: string;
          source_work_template_requirement_id?: string;
          work_template_application_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "job_capability_requirement_or_source_work_template_require_fkey";
            columns: ["source_work_template_requirement_id"];
            isOneToOne: false;
            referencedRelation: "work_template_capability_requirements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_capability_requirement_or_work_template_application_id_fkey";
            columns: ["work_template_application_id"];
            isOneToOne: false;
            referencedRelation: "work_template_applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_capability_requirement_origins_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_capability_requirement_origins_requirement_id_fkey";
            columns: ["requirement_id"];
            isOneToOne: false;
            referencedRelation: "job_capability_requirements";
            referencedColumns: ["id"];
          },
        ];
      };
      job_capability_requirements: {
        Row: {
          capability_id: string;
          created_at: string;
          created_by: string | null;
          id: string;
          job_id: string | null;
          organization_id: string;
          project_id: string | null;
          require_confirmation: boolean;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          capability_id: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          job_id?: string | null;
          organization_id: string;
          project_id?: string | null;
          require_confirmation?: boolean;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          capability_id?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          job_id?: string | null;
          organization_id?: string;
          project_id?: string | null;
          require_confirmation?: boolean;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "job_capability_requirements_capability_id_fkey";
            columns: ["capability_id"];
            isOneToOne: false;
            referencedRelation: "organization_capabilities";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_capability_requirements_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_capability_requirements_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_capability_requirements_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      job_equipment_signals: {
        Row: {
          assignment_id: string;
          id: string;
          organization_id: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          assignment_id: string;
          id?: string;
          organization_id: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          assignment_id?: string;
          id?: string;
          organization_id?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "job_equipment_signals_assignment_id_organization_id_fkey";
            columns: ["assignment_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "job_assignments";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "job_equipment_signals_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      job_instruction_item_dependencies: {
        Row: {
          created_at: string;
          created_by: string | null;
          dependent_item_id: string;
          id: string;
          organization_id: string;
          predecessor_item_id: string;
          source_work_template_dependency_id: string | null;
          work_template_application_id: string | null;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          dependent_item_id: string;
          id?: string;
          organization_id: string;
          predecessor_item_id: string;
          source_work_template_dependency_id?: string | null;
          work_template_application_id?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          dependent_item_id?: string;
          id?: string;
          organization_id?: string;
          predecessor_item_id?: string;
          source_work_template_dependency_id?: string | null;
          work_template_application_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "job_instruction_item_dependen_source_work_template_depende_fkey";
            columns: ["source_work_template_dependency_id"];
            isOneToOne: false;
            referencedRelation: "work_template_item_dependencies";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_instruction_item_dependen_work_template_application_id_fkey";
            columns: ["work_template_application_id"];
            isOneToOne: false;
            referencedRelation: "work_template_applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_instruction_item_dependencies_dependent_item_id_fkey";
            columns: ["dependent_item_id"];
            isOneToOne: false;
            referencedRelation: "job_instruction_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_instruction_item_dependencies_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_instruction_item_dependencies_predecessor_item_id_fkey";
            columns: ["predecessor_item_id"];
            isOneToOne: false;
            referencedRelation: "job_instruction_items";
            referencedColumns: ["id"];
          },
        ];
      };
      job_instruction_item_events: {
        Row: {
          created_at: string;
          created_by: string | null;
          event_type: string;
          id: string;
          instruction_item_id: string;
          organization_id: string;
          previous_version: number;
          resulting_version: number;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          event_type: string;
          id?: string;
          instruction_item_id: string;
          organization_id: string;
          previous_version: number;
          resulting_version: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          event_type?: string;
          id?: string;
          instruction_item_id?: string;
          organization_id?: string;
          previous_version?: number;
          resulting_version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "job_instruction_item_events_instruction_item_id_fkey";
            columns: ["instruction_item_id"];
            isOneToOne: false;
            referencedRelation: "job_instruction_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_instruction_item_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      job_instruction_item_evidence_fulfillments: {
        Row: {
          artifact_revision_id: string | null;
          created_at: string;
          created_by: string;
          document_id: string | null;
          evidence_requirement_id: string;
          id: string;
          note: string | null;
          organization_id: string;
          removal_reason: string | null;
          removed_at: string | null;
          removed_by: string | null;
          version: number;
        };
        Insert: {
          artifact_revision_id?: string | null;
          created_at?: string;
          created_by: string;
          document_id?: string | null;
          evidence_requirement_id: string;
          id: string;
          note?: string | null;
          organization_id: string;
          removal_reason?: string | null;
          removed_at?: string | null;
          removed_by?: string | null;
          version?: number;
        };
        Update: {
          artifact_revision_id?: string | null;
          created_at?: string;
          created_by?: string;
          document_id?: string | null;
          evidence_requirement_id?: string;
          id?: string;
          note?: string | null;
          organization_id?: string;
          removal_reason?: string | null;
          removed_at?: string | null;
          removed_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "job_instruction_evidence_fulfillments_revision_fkey";
            columns: ["artifact_revision_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_artifact_revisions";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "job_instruction_item_evidence_fulf_evidence_requirement_id_fkey";
            columns: ["evidence_requirement_id"];
            isOneToOne: false;
            referencedRelation: "job_instruction_item_evidence_requirements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_instruction_item_evidence_fulfillments_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_instruction_item_evidence_fulfillments_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "ordinary_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_instruction_item_evidence_fulfillments_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      job_instruction_item_evidence_requirements: {
        Row: {
          created_at: string;
          created_by: string | null;
          description: string;
          document_category: string;
          id: string;
          instruction_item_id: string;
          organization_id: string;
          sort_order: number;
          source_work_template_evidence_id: string | null;
          updated_at: string;
          updated_by: string | null;
          work_template_application_id: string | null;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          description: string;
          document_category: string;
          id?: string;
          instruction_item_id: string;
          organization_id: string;
          sort_order: number;
          source_work_template_evidence_id?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          work_template_application_id?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          description?: string;
          document_category?: string;
          id?: string;
          instruction_item_id?: string;
          organization_id?: string;
          sort_order?: number;
          source_work_template_evidence_id?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          work_template_application_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "job_instruction_item_evidence_requirem_instruction_item_id_fkey";
            columns: ["instruction_item_id"];
            isOneToOne: false;
            referencedRelation: "job_instruction_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_instruction_item_evidence_requirements_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_instruction_item_evidence_source_work_template_evidenc_fkey";
            columns: ["source_work_template_evidence_id"];
            isOneToOne: false;
            referencedRelation: "work_template_item_evidence_requirements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_instruction_item_evidence_work_template_application_id_fkey";
            columns: ["work_template_application_id"];
            isOneToOne: false;
            referencedRelation: "work_template_applications";
            referencedColumns: ["id"];
          },
        ];
      };
      job_instruction_items: {
        Row: {
          completion_version: number;
          content: string;
          created_at: string;
          created_by: string;
          group_label: string | null;
          id: string;
          is_completed: boolean;
          item_kind: string;
          job_id: string | null;
          last_status_changed_at: string | null;
          last_status_changed_by: string | null;
          notes: string | null;
          organization_id: string;
          project_id: string | null;
          requirement_state: string;
          sort_order: number;
          source_work_template_item_id: string | null;
          updated_at: string;
          work_template_application_id: string | null;
        };
        Insert: {
          completion_version?: number;
          content: string;
          created_at?: string;
          created_by: string;
          group_label?: string | null;
          id?: string;
          is_completed?: boolean;
          item_kind?: string;
          job_id?: string | null;
          last_status_changed_at?: string | null;
          last_status_changed_by?: string | null;
          notes?: string | null;
          organization_id: string;
          project_id?: string | null;
          requirement_state?: string;
          sort_order?: number;
          source_work_template_item_id?: string | null;
          updated_at?: string;
          work_template_application_id?: string | null;
        };
        Update: {
          completion_version?: number;
          content?: string;
          created_at?: string;
          created_by?: string;
          group_label?: string | null;
          id?: string;
          is_completed?: boolean;
          item_kind?: string;
          job_id?: string | null;
          last_status_changed_at?: string | null;
          last_status_changed_by?: string | null;
          notes?: string | null;
          organization_id?: string;
          project_id?: string | null;
          requirement_state?: string;
          sort_order?: number;
          source_work_template_item_id?: string | null;
          updated_at?: string;
          work_template_application_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "job_instruction_items_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_instruction_items_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_instruction_items_last_status_changed_by_fkey";
            columns: ["last_status_changed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_instruction_items_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_instruction_items_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_instruction_items_source_work_template_item_id_fkey";
            columns: ["source_work_template_item_id"];
            isOneToOne: false;
            referencedRelation: "work_template_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_instruction_items_work_template_application_id_fkey";
            columns: ["work_template_application_id"];
            isOneToOne: false;
            referencedRelation: "work_template_applications";
            referencedColumns: ["id"];
          },
        ];
      };
      job_material_lines: {
        Row: {
          billable_quantity: number;
          created_at: string;
          created_by: string | null;
          id: string;
          is_billable: boolean;
          is_unplanned: boolean;
          item_id: string;
          job_id: string | null;
          notes: string | null;
          organization_id: string;
          planned_quantity: number;
          preferred_location_id: string | null;
          project_id: string | null;
          returned_quantity: number;
          source_id: string | null;
          source_kind: string | null;
          source_work_template_material_line_id: string | null;
          status: string;
          taken_quantity: number;
          updated_at: string;
          used_quantity: number;
          work_template_application_id: string | null;
        };
        Insert: {
          billable_quantity?: number;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_billable?: boolean;
          is_unplanned?: boolean;
          item_id: string;
          job_id?: string | null;
          notes?: string | null;
          organization_id: string;
          planned_quantity?: number;
          preferred_location_id?: string | null;
          project_id?: string | null;
          returned_quantity?: number;
          source_id?: string | null;
          source_kind?: string | null;
          source_work_template_material_line_id?: string | null;
          status?: string;
          taken_quantity?: number;
          updated_at?: string;
          used_quantity?: number;
          work_template_application_id?: string | null;
        };
        Update: {
          billable_quantity?: number;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_billable?: boolean;
          is_unplanned?: boolean;
          item_id?: string;
          job_id?: string | null;
          notes?: string | null;
          organization_id?: string;
          planned_quantity?: number;
          preferred_location_id?: string | null;
          project_id?: string | null;
          returned_quantity?: number;
          source_id?: string | null;
          source_kind?: string | null;
          source_work_template_material_line_id?: string | null;
          status?: string;
          taken_quantity?: number;
          updated_at?: string;
          used_quantity?: number;
          work_template_application_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "job_material_lines_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_material_lines_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_material_lines_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_material_lines_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_material_lines_preferred_location_id_fkey";
            columns: ["preferred_location_id"];
            isOneToOne: false;
            referencedRelation: "inventory_locations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_material_lines_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_material_lines_source_work_template_material_line_id_fkey";
            columns: ["source_work_template_material_line_id"];
            isOneToOne: false;
            referencedRelation: "work_template_material_lines";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_material_lines_work_template_application_id_fkey";
            columns: ["work_template_application_id"];
            isOneToOne: false;
            referencedRelation: "work_template_applications";
            referencedColumns: ["id"];
          },
        ];
      };
      job_material_use_events: {
        Row: {
          actor_id: string;
          corrects_event_id: string | null;
          cost_amount_cents: number | null;
          cost_price_quantity: number | null;
          created_at: string;
          id: string;
          item_id: string;
          job_id: string | null;
          job_material_line_id: string;
          note: string | null;
          operation_id: string | null;
          organization_id: string;
          project_id: string | null;
          quantity: number;
          unit: string;
        };
        Insert: {
          actor_id: string;
          corrects_event_id?: string | null;
          cost_amount_cents?: number | null;
          cost_price_quantity?: number | null;
          created_at?: string;
          id?: string;
          item_id: string;
          job_id?: string | null;
          job_material_line_id: string;
          note?: string | null;
          operation_id?: string | null;
          organization_id: string;
          project_id?: string | null;
          quantity: number;
          unit: string;
        };
        Update: {
          actor_id?: string;
          corrects_event_id?: string | null;
          cost_amount_cents?: number | null;
          cost_price_quantity?: number | null;
          created_at?: string;
          id?: string;
          item_id?: string;
          job_id?: string | null;
          job_material_line_id?: string;
          note?: string | null;
          operation_id?: string | null;
          organization_id?: string;
          project_id?: string | null;
          quantity?: number;
          unit?: string;
        };
        Relationships: [
          {
            foreignKeyName: "job_material_use_events_actor_id_fkey";
            columns: ["actor_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_material_use_events_corrects_event_id_fkey";
            columns: ["corrects_event_id"];
            isOneToOne: false;
            referencedRelation: "job_material_use_events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_material_use_events_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_material_use_events_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_material_use_events_job_material_line_id_fkey";
            columns: ["job_material_line_id"];
            isOneToOne: false;
            referencedRelation: "job_material_lines";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_material_use_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_material_use_events_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      job_qualification_assessments: {
        Row: {
          assessed_for_date: string;
          coverage_fingerprint: string;
          coverage_snapshot: Json;
          created_at: string;
          created_by: string | null;
          id: string;
          job_id: string;
          organization_id: string;
          override_reason: string | null;
          requirements_snapshot: Json;
          selected_employee_record_ids: string[];
          selected_user_ids: string[];
          team_source_id: string | null;
        };
        Insert: {
          assessed_for_date: string;
          coverage_fingerprint: string;
          coverage_snapshot?: Json;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          job_id: string;
          organization_id: string;
          override_reason?: string | null;
          requirements_snapshot?: Json;
          selected_employee_record_ids?: string[];
          selected_user_ids?: string[];
          team_source_id?: string | null;
        };
        Update: {
          assessed_for_date?: string;
          coverage_fingerprint?: string;
          coverage_snapshot?: Json;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          job_id?: string;
          organization_id?: string;
          override_reason?: string | null;
          requirements_snapshot?: Json;
          selected_employee_record_ids?: string[];
          selected_user_ids?: string[];
          team_source_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "job_qualification_assessments_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_qualification_assessments_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_qualification_assessments_team_source_id_fkey";
            columns: ["team_source_id"];
            isOneToOne: false;
            referencedRelation: "teams";
            referencedColumns: ["id"];
          },
        ];
      };
      job_visit_reports: {
        Row: {
          captured_at: string;
          created_at: string;
          execution_version: number;
          id: string;
          job_id: string;
          maintenance_visit: boolean;
          not_possible_reason: string | null;
          note: string | null;
          open_point: string | null;
          operation_id: string;
          organization_id: string;
          outcome: string;
          reported_by: string | null;
          visit_id: string | null;
        };
        Insert: {
          captured_at: string;
          created_at?: string;
          execution_version: number;
          id?: string;
          job_id: string;
          maintenance_visit: boolean;
          not_possible_reason?: string | null;
          note?: string | null;
          open_point?: string | null;
          operation_id: string;
          organization_id: string;
          outcome: string;
          reported_by?: string | null;
          visit_id?: string | null;
        };
        Update: {
          captured_at?: string;
          created_at?: string;
          execution_version?: number;
          id?: string;
          job_id?: string;
          maintenance_visit?: boolean;
          not_possible_reason?: string | null;
          note?: string | null;
          open_point?: string | null;
          operation_id?: string;
          organization_id?: string;
          outcome?: string;
          reported_by?: string | null;
          visit_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "job_visit_reports_job_fk";
            columns: ["job_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "job_visit_reports_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_visit_reports_visit_id_fkey";
            columns: ["visit_id"];
            isOneToOne: false;
            referencedRelation: "planning_occurrences";
            referencedColumns: ["id"];
          },
        ];
      };
      jobs: {
        Row: {
          actual_completion_date: string | null;
          client_id: string | null;
          contact_id: string | null;
          created_at: string;
          created_by: string;
          description: string | null;
          estimated_duration_minutes: number | null;
          execution_state:
            | Database["public"]["Enums"]["work_execution_state"]
            | null;
          execution_version: number;
          id: string;
          job_number: string | null;
          location: string | null;
          organization_id: string;
          planned_date: string | null;
          planned_time: string | null;
          planned_working_minutes: number | null;
          priority: Database["public"]["Enums"]["job_priority"];
          project_id: string | null;
          site_id: string | null;
          source_number: string | null;
          status: Database["public"]["Enums"]["job_status"];
          title: string;
          updated_at: string;
        };
        Insert: {
          actual_completion_date?: string | null;
          client_id?: string | null;
          contact_id?: string | null;
          created_at?: string;
          created_by: string;
          description?: string | null;
          estimated_duration_minutes?: number | null;
          execution_state?:
            | Database["public"]["Enums"]["work_execution_state"]
            | null;
          execution_version?: number;
          id?: string;
          job_number?: string | null;
          location?: string | null;
          organization_id: string;
          planned_date?: string | null;
          planned_time?: string | null;
          planned_working_minutes?: number | null;
          priority?: Database["public"]["Enums"]["job_priority"];
          project_id?: string | null;
          site_id?: string | null;
          source_number?: string | null;
          status?: Database["public"]["Enums"]["job_status"];
          title: string;
          updated_at?: string;
        };
        Update: {
          actual_completion_date?: string | null;
          client_id?: string | null;
          contact_id?: string | null;
          created_at?: string;
          created_by?: string;
          description?: string | null;
          estimated_duration_minutes?: number | null;
          execution_state?:
            | Database["public"]["Enums"]["work_execution_state"]
            | null;
          execution_version?: number;
          id?: string;
          job_number?: string | null;
          location?: string | null;
          organization_id?: string;
          planned_date?: string | null;
          planned_time?: string | null;
          planned_working_minutes?: number | null;
          priority?: Database["public"]["Enums"]["job_priority"];
          project_id?: string | null;
          site_id?: string | null;
          source_number?: string | null;
          status?: Database["public"]["Enums"]["job_status"];
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "jobs_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "jobs_contact_id_fkey";
            columns: ["contact_id"];
            isOneToOne: false;
            referencedRelation: "client_contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "jobs_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "jobs_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "jobs_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "jobs_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "client_sites";
            referencedColumns: ["id"];
          },
        ];
      };
      leistung_price_versions: {
        Row: {
          cost_rate_cents: number | null;
          created_at: string;
          created_by: string | null;
          id: string;
          leistung_id: string;
          organization_id: string;
          sale_price_cents: number;
          valid_from: string;
        };
        Insert: {
          cost_rate_cents?: number | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          leistung_id: string;
          organization_id: string;
          sale_price_cents: number;
          valid_from: string;
        };
        Update: {
          cost_rate_cents?: number | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          leistung_id?: string;
          organization_id?: string;
          sale_price_cents?: number;
          valid_from?: string;
        };
        Relationships: [
          {
            foreignKeyName: "leistung_price_versions_leistung_fk";
            columns: ["leistung_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "leistungen";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "leistung_price_versions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      leistung_signals: {
        Row: {
          id: string;
          organization_id: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          organization_id: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "leistung_signals_leistung_fk";
            columns: ["id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "leistungen";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      leistungen: {
        Row: {
          archived_at: string | null;
          created_at: string;
          created_by: string | null;
          description: string;
          id: string;
          kind: string;
          leistung_number: string;
          name: string;
          organization_id: string;
          tax_rate_basis_points: number;
          unit: string;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          archived_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          description?: string;
          id?: string;
          kind: string;
          leistung_number: string;
          name: string;
          organization_id: string;
          tax_rate_basis_points: number;
          unit: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          archived_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          description?: string;
          id?: string;
          kind?: string;
          leistung_number?: string;
          name?: string;
          organization_id?: string;
          tax_rate_basis_points?: number;
          unit?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "leistungen_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      maintenance_billing_decisions: {
        Row: {
          actor_id: string | null;
          billing_day: string | null;
          created_at: string;
          id: string;
          idempotency_key: string;
          invoice_number: string | null;
          job_id: string;
          kind: string;
          organization_id: string;
          reason: string | null;
          reverses_id: string | null;
        };
        Insert: {
          actor_id?: string | null;
          billing_day?: string | null;
          created_at?: string;
          id?: string;
          idempotency_key: string;
          invoice_number?: string | null;
          job_id: string;
          kind: string;
          organization_id: string;
          reason?: string | null;
          reverses_id?: string | null;
        };
        Update: {
          actor_id?: string | null;
          billing_day?: string | null;
          created_at?: string;
          id?: string;
          idempotency_key?: string;
          invoice_number?: string | null;
          job_id?: string;
          kind?: string;
          organization_id?: string;
          reason?: string | null;
          reverses_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "maintenance_billing_decisions_job_id_organization_id_fkey";
            columns: ["job_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_billing_decisions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "maintenance_billing_decisions_reverses_id_organization_id_fkey";
            columns: ["reverses_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_billing_decisions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      maintenance_coverage_events: {
        Row: {
          actor_id: string;
          after_snapshot: Json;
          before_snapshot: Json | null;
          event_type: Database["public"]["Enums"]["maintenance_coverage_event_type"];
          id: string;
          idempotency_key: string;
          maintenance_coverage_id: string;
          organization_id: string;
          reason: string | null;
          recorded_at: string;
          request_operation: string;
          request_payload: Json;
        };
        Insert: {
          actor_id: string;
          after_snapshot: Json;
          before_snapshot?: Json | null;
          event_type: Database["public"]["Enums"]["maintenance_coverage_event_type"];
          id?: string;
          idempotency_key: string;
          maintenance_coverage_id: string;
          organization_id: string;
          reason?: string | null;
          recorded_at?: string;
          request_operation: string;
          request_payload: Json;
        };
        Update: {
          actor_id?: string;
          after_snapshot?: Json;
          before_snapshot?: Json | null;
          event_type?: Database["public"]["Enums"]["maintenance_coverage_event_type"];
          id?: string;
          idempotency_key?: string;
          maintenance_coverage_id?: string;
          organization_id?: string;
          reason?: string | null;
          recorded_at?: string;
          request_operation?: string;
          request_payload?: Json;
        };
        Relationships: [
          {
            foreignKeyName: "maintenance_coverage_events_maintenance_coverage_id_organi_fkey";
            columns: ["maintenance_coverage_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_coverages";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_coverage_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      maintenance_coverages: {
        Row: {
          client_id: string;
          coverage_number: string;
          created_at: string;
          created_by: string;
          description: string | null;
          id: string;
          notice_date: string | null;
          operational_note: string | null;
          organization_id: string;
          reference: string | null;
          renewal_date: string | null;
          review_due_date: string | null;
          site_id: string | null;
          status: Database["public"]["Enums"]["maintenance_coverage_status"];
          updated_at: string;
          updated_by: string;
          valid_from: string | null;
          valid_until: string | null;
          version: number;
        };
        Insert: {
          client_id: string;
          coverage_number: string;
          created_at?: string;
          created_by: string;
          description?: string | null;
          id: string;
          notice_date?: string | null;
          operational_note?: string | null;
          organization_id: string;
          reference?: string | null;
          renewal_date?: string | null;
          review_due_date?: string | null;
          site_id?: string | null;
          status?: Database["public"]["Enums"]["maintenance_coverage_status"];
          updated_at?: string;
          updated_by: string;
          valid_from?: string | null;
          valid_until?: string | null;
          version?: number;
        };
        Update: {
          client_id?: string;
          coverage_number?: string;
          created_at?: string;
          created_by?: string;
          description?: string | null;
          id?: string;
          notice_date?: string | null;
          operational_note?: string | null;
          organization_id?: string;
          reference?: string | null;
          renewal_date?: string | null;
          review_due_date?: string | null;
          site_id?: string | null;
          status?: Database["public"]["Enums"]["maintenance_coverage_status"];
          updated_at?: string;
          updated_by?: string;
          valid_from?: string | null;
          valid_until?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "maintenance_coverages_client_id_organization_id_fkey";
            columns: ["client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_coverages_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "maintenance_coverages_site_id_organization_id_fkey";
            columns: ["site_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "client_sites";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      maintenance_due_evidence_links: {
        Row: {
          created_at: string;
          created_by: string;
          id: string;
          maintenance_due_work_id: string;
          organization_id: string;
          work_artifact_revision_id: string;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          id?: string;
          maintenance_due_work_id: string;
          organization_id: string;
          work_artifact_revision_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          id?: string;
          maintenance_due_work_id?: string;
          organization_id?: string;
          work_artifact_revision_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "maintenance_due_evidence_link_maintenance_due_work_id_orga_fkey";
            columns: ["maintenance_due_work_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_due_work";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_due_evidence_link_work_artifact_revision_id_or_fkey";
            columns: ["work_artifact_revision_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_artifact_revisions";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_due_evidence_links_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      maintenance_due_work: {
        Row: {
          completed_on: string | null;
          created_at: string;
          created_by: string;
          due_date: string;
          exception_reason: string | null;
          id: string;
          job_id: string | null;
          maintenance_plan_id: string;
          maintenance_plan_revision_id: string;
          next_due_date: string | null;
          organization_id: string;
          original_due_date: string;
          planning_occurrence_id: string | null;
          return_for_due_work_id: string | null;
          scope_outcome:
            | Database["public"]["Enums"]["maintenance_scope_outcome"]
            | null;
          status: Database["public"]["Enums"]["maintenance_due_status"];
          updated_at: string;
          updated_by: string;
          version: number;
          window_end_date: string;
          window_start_date: string;
        };
        Insert: {
          completed_on?: string | null;
          created_at?: string;
          created_by: string;
          due_date: string;
          exception_reason?: string | null;
          id: string;
          job_id?: string | null;
          maintenance_plan_id: string;
          maintenance_plan_revision_id: string;
          next_due_date?: string | null;
          organization_id: string;
          original_due_date: string;
          planning_occurrence_id?: string | null;
          return_for_due_work_id?: string | null;
          scope_outcome?:
            | Database["public"]["Enums"]["maintenance_scope_outcome"]
            | null;
          status?: Database["public"]["Enums"]["maintenance_due_status"];
          updated_at?: string;
          updated_by: string;
          version?: number;
          window_end_date: string;
          window_start_date: string;
        };
        Update: {
          completed_on?: string | null;
          created_at?: string;
          created_by?: string;
          due_date?: string;
          exception_reason?: string | null;
          id?: string;
          job_id?: string | null;
          maintenance_plan_id?: string;
          maintenance_plan_revision_id?: string;
          next_due_date?: string | null;
          organization_id?: string;
          original_due_date?: string;
          planning_occurrence_id?: string | null;
          return_for_due_work_id?: string | null;
          scope_outcome?:
            | Database["public"]["Enums"]["maintenance_scope_outcome"]
            | null;
          status?: Database["public"]["Enums"]["maintenance_due_status"];
          updated_at?: string;
          updated_by?: string;
          version?: number;
          window_end_date?: string;
          window_start_date?: string;
        };
        Relationships: [
          {
            foreignKeyName: "maintenance_due_work_job_id_organization_id_fkey";
            columns: ["job_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_due_work_maintenance_plan_id_organization_id_fkey";
            columns: ["maintenance_plan_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_plans";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_due_work_maintenance_plan_revision_id_organiza_fkey";
            columns: ["maintenance_plan_revision_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_plan_revisions";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_due_work_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "maintenance_due_work_planning_occurrence_id_organization_i_fkey";
            columns: ["planning_occurrence_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "planning_occurrences";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_due_work_return_for_fkey";
            columns: ["return_for_due_work_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_due_work";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      maintenance_due_work_events: {
        Row: {
          actor_id: string;
          after_snapshot: Json;
          before_snapshot: Json | null;
          event_type: Database["public"]["Enums"]["maintenance_due_event_type"];
          id: string;
          idempotency_key: string;
          maintenance_due_work_id: string;
          missed_job_id: string | null;
          missed_reason:
            | Database["public"]["Enums"]["maintenance_missed_visit_reason"]
            | null;
          organization_id: string;
          reason: string | null;
          recorded_at: string;
          request_operation: string;
          request_payload: Json;
        };
        Insert: {
          actor_id: string;
          after_snapshot: Json;
          before_snapshot?: Json | null;
          event_type: Database["public"]["Enums"]["maintenance_due_event_type"];
          id?: string;
          idempotency_key: string;
          maintenance_due_work_id: string;
          missed_job_id?: string | null;
          missed_reason?:
            | Database["public"]["Enums"]["maintenance_missed_visit_reason"]
            | null;
          organization_id: string;
          reason?: string | null;
          recorded_at?: string;
          request_operation: string;
          request_payload: Json;
        };
        Update: {
          actor_id?: string;
          after_snapshot?: Json;
          before_snapshot?: Json | null;
          event_type?: Database["public"]["Enums"]["maintenance_due_event_type"];
          id?: string;
          idempotency_key?: string;
          maintenance_due_work_id?: string;
          missed_job_id?: string | null;
          missed_reason?:
            | Database["public"]["Enums"]["maintenance_missed_visit_reason"]
            | null;
          organization_id?: string;
          reason?: string | null;
          recorded_at?: string;
          request_operation?: string;
          request_payload?: Json;
        };
        Relationships: [
          {
            foreignKeyName: "maintenance_due_work_events_maintenance_due_work_id_organi_fkey";
            columns: ["maintenance_due_work_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_due_work";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_due_work_events_missed_job_fkey";
            columns: ["missed_job_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_due_work_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      maintenance_plan_events: {
        Row: {
          actor_id: string;
          after_snapshot: Json;
          before_snapshot: Json | null;
          event_type: Database["public"]["Enums"]["maintenance_plan_event_type"];
          id: string;
          idempotency_key: string;
          maintenance_plan_id: string;
          organization_id: string;
          reason: string | null;
          recorded_at: string;
          request_operation: string;
          request_payload: Json;
        };
        Insert: {
          actor_id: string;
          after_snapshot: Json;
          before_snapshot?: Json | null;
          event_type: Database["public"]["Enums"]["maintenance_plan_event_type"];
          id?: string;
          idempotency_key: string;
          maintenance_plan_id: string;
          organization_id: string;
          reason?: string | null;
          recorded_at?: string;
          request_operation: string;
          request_payload: Json;
        };
        Update: {
          actor_id?: string;
          after_snapshot?: Json;
          before_snapshot?: Json | null;
          event_type?: Database["public"]["Enums"]["maintenance_plan_event_type"];
          id?: string;
          idempotency_key?: string;
          maintenance_plan_id?: string;
          organization_id?: string;
          reason?: string | null;
          recorded_at?: string;
          request_operation?: string;
          request_payload?: Json;
        };
        Relationships: [
          {
            foreignKeyName: "maintenance_plan_events_maintenance_plan_id_organization_i_fkey";
            columns: ["maintenance_plan_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_plans";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_plan_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      maintenance_plan_revision_equipment: {
        Row: {
          created_at: string;
          created_by: string;
          equipment_id: string;
          id: string;
          maintenance_plan_revision_id: string;
          organization_id: string;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          equipment_id: string;
          id?: string;
          maintenance_plan_revision_id: string;
          organization_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          equipment_id?: string;
          id?: string;
          maintenance_plan_revision_id?: string;
          organization_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "maintenance_plan_revision_equ_equipment_id_organization_id_fkey";
            columns: ["equipment_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "installed_equipment";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_plan_revision_equ_maintenance_plan_revision_id_fkey";
            columns: ["maintenance_plan_revision_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_plan_revisions";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_plan_revision_equipment_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      maintenance_plan_revisions: {
        Row: {
          created_at: string;
          created_by: string;
          due_window_after_days: number;
          due_window_before_days: number;
          effective_from_date: string;
          first_due_date: string;
          id: string;
          interval_months: number;
          maintenance_plan_id: string;
          next_due_basis: Database["public"]["Enums"]["maintenance_next_due_basis"];
          operational_instructions: string | null;
          organization_id: string;
          overlap_reason: string | null;
          planned_duration_minutes: number;
          reason: string;
          revision_number: number;
          template_version_id: string;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          due_window_after_days?: number;
          due_window_before_days?: number;
          effective_from_date: string;
          first_due_date: string;
          id: string;
          interval_months: number;
          maintenance_plan_id: string;
          next_due_basis: Database["public"]["Enums"]["maintenance_next_due_basis"];
          operational_instructions?: string | null;
          organization_id: string;
          overlap_reason?: string | null;
          planned_duration_minutes: number;
          reason: string;
          revision_number: number;
          template_version_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          due_window_after_days?: number;
          due_window_before_days?: number;
          effective_from_date?: string;
          first_due_date?: string;
          id?: string;
          interval_months?: number;
          maintenance_plan_id?: string;
          next_due_basis?: Database["public"]["Enums"]["maintenance_next_due_basis"];
          operational_instructions?: string | null;
          organization_id?: string;
          overlap_reason?: string | null;
          planned_duration_minutes?: number;
          reason?: string;
          revision_number?: number;
          template_version_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "maintenance_plan_revisions_maintenance_plan_id_organizatio_fkey";
            columns: ["maintenance_plan_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_plans";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_plan_revisions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "maintenance_plan_revisions_template_version_id_organizatio_fkey";
            columns: ["template_version_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_template_versions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      maintenance_plans: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          client_id: string;
          created_at: string;
          created_by: string;
          current_revision_id: string | null;
          generation_through_date: string | null;
          id: string;
          maintenance_coverage_id: string | null;
          organization_id: string;
          plan_number: string;
          site_id: string;
          status: Database["public"]["Enums"]["maintenance_plan_status"];
          updated_at: string;
          updated_by: string;
          version: number;
        };
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          client_id: string;
          created_at?: string;
          created_by: string;
          current_revision_id?: string | null;
          generation_through_date?: string | null;
          id: string;
          maintenance_coverage_id?: string | null;
          organization_id: string;
          plan_number: string;
          site_id: string;
          status?: Database["public"]["Enums"]["maintenance_plan_status"];
          updated_at?: string;
          updated_by: string;
          version?: number;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          client_id?: string;
          created_at?: string;
          created_by?: string;
          current_revision_id?: string | null;
          generation_through_date?: string | null;
          id?: string;
          maintenance_coverage_id?: string | null;
          organization_id?: string;
          plan_number?: string;
          site_id?: string;
          status?: Database["public"]["Enums"]["maintenance_plan_status"];
          updated_at?: string;
          updated_by?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "maintenance_plans_client_id_organization_id_fkey";
            columns: ["client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_plans_current_revision_fkey";
            columns: ["current_revision_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_plan_revisions";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_plans_maintenance_coverage_id_organization_id_fkey";
            columns: ["maintenance_coverage_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_coverages";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_plans_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "maintenance_plans_site_id_organization_id_fkey";
            columns: ["site_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "client_sites";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      maintenance_service_case_links: {
        Row: {
          created_at: string;
          created_by: string;
          id: string;
          maintenance_due_work_id: string;
          maintenance_plan_id: string;
          organization_id: string;
          reason: string;
          service_case_id: string;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          id?: string;
          maintenance_due_work_id: string;
          maintenance_plan_id: string;
          organization_id: string;
          reason: string;
          service_case_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          id?: string;
          maintenance_due_work_id?: string;
          maintenance_plan_id?: string;
          organization_id?: string;
          reason?: string;
          service_case_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "maintenance_service_case_link_maintenance_due_work_id_orga_fkey";
            columns: ["maintenance_due_work_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_due_work";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_service_case_link_maintenance_plan_id_organiza_fkey";
            columns: ["maintenance_plan_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_plans";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_service_case_link_service_case_id_organization_fkey";
            columns: ["service_case_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "service_cases";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_service_case_links_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      maintenance_service_reports: {
        Row: {
          created_at: string;
          created_by: string;
          document_id: string;
          id: string;
          maintenance_due_work_id: string;
          organization_id: string;
          replaces_report_id: string | null;
          report_number: number;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          document_id: string;
          id: string;
          maintenance_due_work_id: string;
          organization_id: string;
          replaces_report_id?: string | null;
          report_number: number;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          document_id?: string;
          id?: string;
          maintenance_due_work_id?: string;
          organization_id?: string;
          replaces_report_id?: string | null;
          report_number?: number;
        };
        Relationships: [
          {
            foreignKeyName: "maintenance_service_reports_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: true;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "maintenance_service_reports_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: true;
            referencedRelation: "ordinary_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "maintenance_service_reports_maintenance_due_work_id_organi_fkey";
            columns: ["maintenance_due_work_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_due_work";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_service_reports_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "maintenance_service_reports_replaces_report_id_organizatio_fkey";
            columns: ["replaces_report_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_service_reports";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      maintenance_visit_finding_resolutions: {
        Row: {
          created_at: string;
          created_by: string;
          id: string;
          maintenance_visit_finding_id: string;
          organization_id: string;
          resolved_by_due_work_id: string;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          id?: string;
          maintenance_visit_finding_id: string;
          organization_id: string;
          resolved_by_due_work_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          id?: string;
          maintenance_visit_finding_id?: string;
          organization_id?: string;
          resolved_by_due_work_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "maintenance_visit_finding_res_maintenance_visit_finding_id_fkey";
            columns: ["maintenance_visit_finding_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_visit_findings";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_visit_finding_res_resolved_by_due_work_id_orga_fkey";
            columns: ["resolved_by_due_work_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_due_work";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_visit_finding_resolutions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      maintenance_visit_findings: {
        Row: {
          client_follow_up_id: string | null;
          created_at: string;
          created_by: string;
          defects: string[];
          id: string;
          maintenance_due_work_id: string;
          next_action: Database["public"]["Enums"]["maintenance_next_action"];
          note: string | null;
          organization_id: string;
          owner_user_id: string | null;
          return_due_work_id: string | null;
          target_date: string | null;
        };
        Insert: {
          client_follow_up_id?: string | null;
          created_at?: string;
          created_by: string;
          defects: string[];
          id?: string;
          maintenance_due_work_id: string;
          next_action: Database["public"]["Enums"]["maintenance_next_action"];
          note?: string | null;
          organization_id: string;
          owner_user_id?: string | null;
          return_due_work_id?: string | null;
          target_date?: string | null;
        };
        Update: {
          client_follow_up_id?: string | null;
          created_at?: string;
          created_by?: string;
          defects?: string[];
          id?: string;
          maintenance_due_work_id?: string;
          next_action?: Database["public"]["Enums"]["maintenance_next_action"];
          note?: string | null;
          organization_id?: string;
          owner_user_id?: string | null;
          return_due_work_id?: string | null;
          target_date?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "maintenance_visit_findings_client_follow_up_id_fkey";
            columns: ["client_follow_up_id"];
            isOneToOne: false;
            referencedRelation: "client_follow_ups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "maintenance_visit_findings_maintenance_due_work_id_organiz_fkey";
            columns: ["maintenance_due_work_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_due_work";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "maintenance_visit_findings_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "maintenance_visit_findings_return_due_work_id_organization_fkey";
            columns: ["return_due_work_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_due_work";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      offer_acceptance_documents: {
        Row: {
          acceptance_id: string;
          created_at: string;
          document_id: string;
          id: string;
          organization_id: string;
        };
        Insert: {
          acceptance_id: string;
          created_at?: string;
          document_id: string;
          id?: string;
          organization_id: string;
        };
        Update: {
          acceptance_id?: string;
          created_at?: string;
          document_id?: string;
          id?: string;
          organization_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "offer_acceptance_documents_acceptance_fk";
            columns: ["acceptance_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "offer_acceptances";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offer_acceptance_documents_document_fk";
            columns: ["document_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offer_acceptance_documents_document_fk";
            columns: ["document_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "ordinary_documents";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offer_acceptance_documents_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      offer_acceptance_withdrawals: {
        Row: {
          acceptance_id: string;
          created_at: string;
          id: string;
          organization_id: string;
          reason: string;
          withdrawn_by: string | null;
        };
        Insert: {
          acceptance_id: string;
          created_at?: string;
          id?: string;
          organization_id: string;
          reason: string;
          withdrawn_by?: string | null;
        };
        Update: {
          acceptance_id?: string;
          created_at?: string;
          id?: string;
          organization_id?: string;
          reason?: string;
          withdrawn_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "offer_acceptance_withdrawals_acceptance_fk";
            columns: ["acceptance_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "offer_acceptances";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offer_acceptance_withdrawals_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      offer_acceptances: {
        Row: {
          accepted_by_name: string;
          accepted_on: string;
          channel: string;
          chosen_options: string[];
          created_at: string;
          gross_cents: number;
          id: string;
          net_cents: number;
          note: string;
          offer_id: string;
          organization_id: string;
          recorded_by: string | null;
          revision: number;
          scope: Json;
          skonto_none_ticked: boolean;
          skonto_tier: Json | null;
          tax_cents: number;
        };
        Insert: {
          accepted_by_name: string;
          accepted_on: string;
          channel: string;
          chosen_options?: string[];
          created_at?: string;
          gross_cents: number;
          id?: string;
          net_cents: number;
          note?: string;
          offer_id: string;
          organization_id: string;
          recorded_by?: string | null;
          revision: number;
          scope: Json;
          skonto_none_ticked?: boolean;
          skonto_tier?: Json | null;
          tax_cents: number;
        };
        Update: {
          accepted_by_name?: string;
          accepted_on?: string;
          channel?: string;
          chosen_options?: string[];
          created_at?: string;
          gross_cents?: number;
          id?: string;
          net_cents?: number;
          note?: string;
          offer_id?: string;
          organization_id?: string;
          recorded_by?: string | null;
          revision?: number;
          scope?: Json;
          skonto_none_ticked?: boolean;
          skonto_tier?: Json | null;
          tax_cents?: number;
        };
        Relationships: [
          {
            foreignKeyName: "offer_acceptances_offer_fk";
            columns: ["offer_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "offers";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offer_acceptances_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "offer_acceptances_revision_fk";
            columns: ["offer_id", "revision"];
            isOneToOne: false;
            referencedRelation: "offer_revisions";
            referencedColumns: ["offer_id", "revision"];
          },
        ];
      };
      offer_events: {
        Row: {
          actor_id: string | null;
          attempt_key: string;
          created_at: string;
          event_type: string;
          id: string;
          offer_id: string;
          organization_id: string;
          payload: Json;
          status: string;
          version: number;
        };
        Insert: {
          actor_id?: string | null;
          attempt_key: string;
          created_at?: string;
          event_type: string;
          id?: string;
          offer_id: string;
          organization_id: string;
          payload?: Json;
          status: string;
          version: number;
        };
        Update: {
          actor_id?: string | null;
          attempt_key?: string;
          created_at?: string;
          event_type?: string;
          id?: string;
          offer_id?: string;
          organization_id?: string;
          payload?: Json;
          status?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "offer_events_offer_fk";
            columns: ["offer_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "offers";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offer_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      offer_package_lines: {
        Row: {
          description: string | null;
          item_id: string | null;
          kind: string;
          leistung_id: string | null;
          name: string | null;
          organization_id: string;
          position: number;
          quantity: number;
          tax_rate_basis_points: number | null;
          unit: string | null;
          unit_price_cents: number | null;
          version_id: string;
        };
        Insert: {
          description?: string | null;
          item_id?: string | null;
          kind: string;
          leistung_id?: string | null;
          name?: string | null;
          organization_id: string;
          position: number;
          quantity: number;
          tax_rate_basis_points?: number | null;
          unit?: string | null;
          unit_price_cents?: number | null;
          version_id: string;
        };
        Update: {
          description?: string | null;
          item_id?: string | null;
          kind?: string;
          leistung_id?: string | null;
          name?: string | null;
          organization_id?: string;
          position?: number;
          quantity?: number;
          tax_rate_basis_points?: number | null;
          unit?: string | null;
          unit_price_cents?: number | null;
          version_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "offer_package_lines_item_fk";
            columns: ["item_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offer_package_lines_leistung_fk";
            columns: ["leistung_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "leistungen";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offer_package_lines_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "offer_package_lines_version_fk";
            columns: ["version_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "offer_package_versions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      offer_package_versions: {
        Row: {
          attempt_key: string;
          created_at: string;
          created_by: string | null;
          id: string;
          line_count: number;
          name: string;
          offer_package_id: string;
          organization_id: string;
          version: number;
        };
        Insert: {
          attempt_key: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          line_count: number;
          name: string;
          offer_package_id: string;
          organization_id: string;
          version: number;
        };
        Update: {
          attempt_key?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          line_count?: number;
          name?: string;
          offer_package_id?: string;
          organization_id?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "offer_package_versions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "offer_package_versions_package_fk";
            columns: ["offer_package_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "offer_packages";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      offer_packages: {
        Row: {
          archived_at: string | null;
          created_at: string;
          created_by: string | null;
          id: string;
          name: string;
          organization_id: string;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        Insert: {
          archived_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          name: string;
          organization_id: string;
          updated_at?: string;
          updated_by?: string | null;
          version: number;
        };
        Update: {
          archived_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          name?: string;
          organization_id?: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "offer_packages_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      offer_positions: {
        Row: {
          alternative_to: number | null;
          amount_cents: number | null;
          description: string;
          id: string;
          item_id: string | null;
          kind: string;
          leistung_id: string | null;
          name: string;
          offer_id: string;
          organization_id: string;
          package_version_id: string | null;
          position: number;
          position_type: string;
          price_adjustment: string | null;
          price_adjustment_percent_hundredths: number | null;
          price_adjustment_scope: string | null;
          price_condition_id: string | null;
          price_quantity: number | null;
          price_source: string | null;
          purchase_cost_cents: number | null;
          purchase_price_quantity: number | null;
          quantity: number | null;
          section_id: string;
          tax_rate_basis_points: number | null;
          tax_split: Json | null;
          unit: string | null;
          unit_label: string | null;
          unit_price_cents: number | null;
        };
        Insert: {
          alternative_to?: number | null;
          amount_cents?: number | null;
          description?: string;
          id?: string;
          item_id?: string | null;
          kind: string;
          leistung_id?: string | null;
          name: string;
          offer_id: string;
          organization_id: string;
          package_version_id?: string | null;
          position: number;
          position_type?: string;
          price_adjustment?: string | null;
          price_adjustment_percent_hundredths?: number | null;
          price_adjustment_scope?: string | null;
          price_condition_id?: string | null;
          price_quantity?: number | null;
          price_source?: string | null;
          purchase_cost_cents?: number | null;
          purchase_price_quantity?: number | null;
          quantity?: number | null;
          section_id: string;
          tax_rate_basis_points?: number | null;
          tax_split?: Json | null;
          unit?: string | null;
          unit_label?: string | null;
          unit_price_cents?: number | null;
        };
        Update: {
          alternative_to?: number | null;
          amount_cents?: number | null;
          description?: string;
          id?: string;
          item_id?: string | null;
          kind?: string;
          leistung_id?: string | null;
          name?: string;
          offer_id?: string;
          organization_id?: string;
          package_version_id?: string | null;
          position?: number;
          position_type?: string;
          price_adjustment?: string | null;
          price_adjustment_percent_hundredths?: number | null;
          price_adjustment_scope?: string | null;
          price_condition_id?: string | null;
          price_quantity?: number | null;
          price_source?: string | null;
          purchase_cost_cents?: number | null;
          purchase_price_quantity?: number | null;
          quantity?: number | null;
          section_id?: string;
          tax_rate_basis_points?: number | null;
          tax_split?: Json | null;
          unit?: string | null;
          unit_label?: string | null;
          unit_price_cents?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "offer_positions_alternative_to_fk";
            columns: ["section_id", "alternative_to"];
            isOneToOne: false;
            referencedRelation: "offer_positions";
            referencedColumns: ["section_id", "position"];
          },
          {
            foreignKeyName: "offer_positions_item_fk";
            columns: ["item_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offer_positions_leistung_fk";
            columns: ["leistung_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "leistungen";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offer_positions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "offer_positions_package_version_fk";
            columns: ["package_version_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "offer_package_versions";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offer_positions_price_condition_fk";
            columns: ["price_condition_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "client_price_conditions";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offer_positions_section_fk";
            columns: ["section_id", "offer_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "offer_sections";
            referencedColumns: ["id", "offer_id", "organization_id"];
          },
        ];
      };
      offer_revisions: {
        Row: {
          channel: string;
          client_id: string;
          content: Json;
          created_at: string;
          document_id: string;
          gross_cents: number;
          id: string;
          net_cents: number;
          offer_id: string;
          offer_number: string;
          organization_id: string;
          recipient_address: string | null;
          recipient_client_id: string;
          recipient_name: string;
          revision: number;
          sent_by: string | null;
          sent_on: string;
          skonto_tiers: Json;
          snapshot: Json;
          tax_cents: number;
          title: string;
          valid_until: string;
        };
        Insert: {
          channel: string;
          client_id: string;
          content: Json;
          created_at?: string;
          document_id: string;
          gross_cents: number;
          id?: string;
          net_cents: number;
          offer_id: string;
          offer_number: string;
          organization_id: string;
          recipient_address?: string | null;
          recipient_client_id: string;
          recipient_name: string;
          revision: number;
          sent_by?: string | null;
          sent_on: string;
          skonto_tiers?: Json;
          snapshot: Json;
          tax_cents: number;
          title: string;
          valid_until: string;
        };
        Update: {
          channel?: string;
          client_id?: string;
          content?: Json;
          created_at?: string;
          document_id?: string;
          gross_cents?: number;
          id?: string;
          net_cents?: number;
          offer_id?: string;
          offer_number?: string;
          organization_id?: string;
          recipient_address?: string | null;
          recipient_client_id?: string;
          recipient_name?: string;
          revision?: number;
          sent_by?: string | null;
          sent_on?: string;
          skonto_tiers?: Json;
          snapshot?: Json;
          tax_cents?: number;
          title?: string;
          valid_until?: string;
        };
        Relationships: [
          {
            foreignKeyName: "offer_revisions_client_fk";
            columns: ["client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offer_revisions_document_fk";
            columns: ["document_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offer_revisions_document_fk";
            columns: ["document_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "ordinary_documents";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offer_revisions_offer_fk";
            columns: ["offer_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "offers";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offer_revisions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "offer_revisions_recipient_fk";
            columns: ["recipient_client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      offer_sections: {
        Row: {
          id: string;
          net_cents: number;
          offer_id: string;
          organization_id: string;
          position: number;
          title: string;
        };
        Insert: {
          id?: string;
          net_cents: number;
          offer_id: string;
          organization_id: string;
          position: number;
          title: string;
        };
        Update: {
          id?: string;
          net_cents?: number;
          offer_id?: string;
          organization_id?: string;
          position?: number;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: "offer_sections_offer_fk";
            columns: ["offer_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "offers";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offer_sections_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      offer_text_blocks: {
        Row: {
          archived_at: string | null;
          attempt_key: string;
          body: string;
          create_attempt_key: string;
          created_at: string;
          created_by: string | null;
          id: string;
          kind: string;
          name: string;
          organization_id: string;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        Insert: {
          archived_at?: string | null;
          attempt_key: string;
          body: string;
          create_attempt_key: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          kind: string;
          name: string;
          organization_id: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Update: {
          archived_at?: string | null;
          attempt_key?: string;
          body?: string;
          create_attempt_key?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          kind?: string;
          name?: string;
          organization_id?: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "offer_text_blocks_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      offers: {
        Row: {
          client_id: string;
          closing_text: string;
          contact_id: string | null;
          content_version: number;
          created_at: string;
          created_by: string | null;
          gross_cents: number;
          id: string;
          job_id: string | null;
          net_cents: number;
          offer_number: string;
          opening_text: string;
          organization_id: string;
          owner_user_id: string | null;
          project_id: string | null;
          recipient_client_id: string;
          recipient_is_default: boolean;
          request_id: string | null;
          site_id: string | null;
          skonto_tiers: Json;
          status: string;
          tax_cents: number;
          title: string;
          updated_at: string;
          updated_by: string | null;
          valid_until: string;
          version: number;
        };
        Insert: {
          client_id: string;
          closing_text?: string;
          contact_id?: string | null;
          content_version?: number;
          created_at?: string;
          created_by?: string | null;
          gross_cents?: number;
          id?: string;
          job_id?: string | null;
          net_cents?: number;
          offer_number: string;
          opening_text?: string;
          organization_id: string;
          owner_user_id?: string | null;
          project_id?: string | null;
          recipient_client_id: string;
          recipient_is_default?: boolean;
          request_id?: string | null;
          site_id?: string | null;
          skonto_tiers?: Json;
          status?: string;
          tax_cents?: number;
          title: string;
          updated_at?: string;
          updated_by?: string | null;
          valid_until: string;
          version?: number;
        };
        Update: {
          client_id?: string;
          closing_text?: string;
          contact_id?: string | null;
          content_version?: number;
          created_at?: string;
          created_by?: string | null;
          gross_cents?: number;
          id?: string;
          job_id?: string | null;
          net_cents?: number;
          offer_number?: string;
          opening_text?: string;
          organization_id?: string;
          owner_user_id?: string | null;
          project_id?: string | null;
          recipient_client_id?: string;
          recipient_is_default?: boolean;
          request_id?: string | null;
          site_id?: string | null;
          skonto_tiers?: Json;
          status?: string;
          tax_cents?: number;
          title?: string;
          updated_at?: string;
          updated_by?: string | null;
          valid_until?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "offers_client_fk";
            columns: ["client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offers_contact_fk";
            columns: ["contact_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "client_contacts";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offers_job_fk";
            columns: ["job_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offers_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "offers_project_fk";
            columns: ["project_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offers_recipient_fk";
            columns: ["recipient_client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offers_request_fk";
            columns: ["request_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "client_requests";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "offers_site_fk";
            columns: ["site_id", "client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "client_sites";
            referencedColumns: ["id", "client_id", "organization_id"];
          },
        ];
      };
      on_call_shift_events: {
        Row: {
          actor_id: string | null;
          cancelled_at: string | null;
          created_at: string;
          ends_at: string;
          handover_note: string;
          id: string;
          kind: string;
          label: string | null;
          member_ids: string[];
          organization_id: string;
          shift_id: string;
          starts_at: string;
          version: number;
        };
        Insert: {
          actor_id?: string | null;
          cancelled_at?: string | null;
          created_at?: string;
          ends_at: string;
          handover_note: string;
          id?: string;
          kind: string;
          label?: string | null;
          member_ids: string[];
          organization_id: string;
          shift_id: string;
          starts_at: string;
          version: number;
        };
        Update: {
          actor_id?: string | null;
          cancelled_at?: string | null;
          created_at?: string;
          ends_at?: string;
          handover_note?: string;
          id?: string;
          kind?: string;
          label?: string | null;
          member_ids?: string[];
          organization_id?: string;
          shift_id?: string;
          starts_at?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "on_call_shift_events_shift_fk";
            columns: ["shift_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "on_call_shifts";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      on_call_shift_members: {
        Row: {
          employee_record_id: string;
          organization_id: string;
          shift_id: string;
        };
        Insert: {
          employee_record_id: string;
          organization_id: string;
          shift_id: string;
        };
        Update: {
          employee_record_id?: string;
          organization_id?: string;
          shift_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "on_call_shift_members_employee_fk";
            columns: ["employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "on_call_shift_members_shift_fk";
            columns: ["shift_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "on_call_shifts";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      on_call_shifts: {
        Row: {
          cancelled_at: string | null;
          created_at: string;
          created_by: string | null;
          ends_at: string;
          handover_note: string;
          id: string;
          label: string | null;
          organization_id: string;
          starts_at: string;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        Insert: {
          cancelled_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          ends_at: string;
          handover_note?: string;
          id?: string;
          label?: string | null;
          organization_id: string;
          starts_at: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Update: {
          cancelled_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          ends_at?: string;
          handover_note?: string;
          id?: string;
          label?: string | null;
          organization_id?: string;
          starts_at?: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "on_call_shifts_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      order_change_lines: {
        Row: {
          acceptance_id: string;
          amount_cents: number | null;
          description: string;
          id: string;
          item_id: string | null;
          kind: string;
          name: string;
          number: string | null;
          option: string | null;
          organization_id: string;
          position: number;
          price_adjustment: Json | null;
          price_quantity: number | null;
          quantity: number | null;
          replaces: string | null;
          section_number: string;
          section_title: string;
          tax_rate_basis_points: number | null;
          tax_split: Json | null;
          unit: string | null;
          unit_label: string | null;
          unit_price_cents: number | null;
        };
        Insert: {
          acceptance_id: string;
          amount_cents?: number | null;
          description?: string;
          id?: string;
          item_id?: string | null;
          kind: string;
          name: string;
          number?: string | null;
          option?: string | null;
          organization_id: string;
          position: number;
          price_adjustment?: Json | null;
          price_quantity?: number | null;
          quantity?: number | null;
          replaces?: string | null;
          section_number: string;
          section_title: string;
          tax_rate_basis_points?: number | null;
          tax_split?: Json | null;
          unit?: string | null;
          unit_label?: string | null;
          unit_price_cents?: number | null;
        };
        Update: {
          acceptance_id?: string;
          amount_cents?: number | null;
          description?: string;
          id?: string;
          item_id?: string | null;
          kind?: string;
          name?: string;
          number?: string | null;
          option?: string | null;
          organization_id?: string;
          position?: number;
          price_adjustment?: Json | null;
          price_quantity?: number | null;
          quantity?: number | null;
          replaces?: string | null;
          section_number?: string;
          section_title?: string;
          tax_rate_basis_points?: number | null;
          tax_split?: Json | null;
          unit?: string | null;
          unit_label?: string | null;
          unit_price_cents?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "order_change_lines_acceptance_fk";
            columns: ["acceptance_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "offer_acceptances";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "order_change_lines_item_fk";
            columns: ["item_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "order_change_lines_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      order_extra_events: {
        Row: {
          actor_id: string | null;
          amount_cents: number | null;
          attempt_key: string | null;
          created_at: string;
          decision: Database["public"]["Enums"]["order_extra_decision"];
          event_type: Database["public"]["Enums"]["order_extra_event_type"];
          id: string;
          lead_state: Database["public"]["Enums"]["order_extra_lead_state"];
          order_extra_id: string;
          organization_id: string;
          price_status: Database["public"]["Enums"]["order_extra_price_status"];
          reason: string | null;
          resulting_version: number;
          revision_id: string;
        };
        Insert: {
          actor_id?: string | null;
          amount_cents?: number | null;
          attempt_key?: string | null;
          created_at?: string;
          decision: Database["public"]["Enums"]["order_extra_decision"];
          event_type: Database["public"]["Enums"]["order_extra_event_type"];
          id?: string;
          lead_state: Database["public"]["Enums"]["order_extra_lead_state"];
          order_extra_id: string;
          organization_id: string;
          price_status: Database["public"]["Enums"]["order_extra_price_status"];
          reason?: string | null;
          resulting_version: number;
          revision_id: string;
        };
        Update: {
          actor_id?: string | null;
          amount_cents?: number | null;
          attempt_key?: string | null;
          created_at?: string;
          decision?: Database["public"]["Enums"]["order_extra_decision"];
          event_type?: Database["public"]["Enums"]["order_extra_event_type"];
          id?: string;
          lead_state?: Database["public"]["Enums"]["order_extra_lead_state"];
          order_extra_id?: string;
          organization_id?: string;
          price_status?: Database["public"]["Enums"]["order_extra_price_status"];
          reason?: string | null;
          resulting_version?: number;
          revision_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "order_extra_events_extra_fk";
            columns: ["order_extra_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "order_extras";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "order_extra_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_extra_events_revision_fk";
            columns: ["revision_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_artifact_revisions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      order_extra_offers: {
        Row: {
          charging_basis_id: string | null;
          created_at: string;
          evidence_revision_id: string;
          offer_id: string;
          order_extra_id: string;
          order_id: string | null;
          organization_id: string;
        };
        Insert: {
          charging_basis_id?: string | null;
          created_at?: string;
          evidence_revision_id: string;
          offer_id: string;
          order_extra_id: string;
          order_id?: string | null;
          organization_id: string;
        };
        Update: {
          charging_basis_id?: string | null;
          created_at?: string;
          evidence_revision_id?: string;
          offer_id?: string;
          order_extra_id?: string;
          order_id?: string | null;
          organization_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "order_extra_offers_charging_basis_fk";
            columns: ["charging_basis_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_charging_bases";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "order_extra_offers_extra_fk";
            columns: ["order_extra_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "order_extras";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "order_extra_offers_offer_fk";
            columns: ["offer_id", "organization_id"];
            isOneToOne: true;
            referencedRelation: "offers";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "order_extra_offers_order_fk";
            columns: ["order_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "order_extra_offers_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_extra_offers_revision_fk";
            columns: ["evidence_revision_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_artifact_revisions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      order_extra_rate_agreements: {
        Row: {
          created_at: string;
          created_by: string | null;
          evidence_revision_id: string;
          id: string;
          order_extra_id: string;
          order_id: string;
          organization_id: string;
          price_day: string;
          pricing: Json;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          evidence_revision_id: string;
          id?: string;
          order_extra_id: string;
          order_id: string;
          organization_id: string;
          price_day: string;
          pricing: Json;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          evidence_revision_id?: string;
          id?: string;
          order_extra_id?: string;
          order_id?: string;
          organization_id?: string;
          price_day?: string;
          pricing?: Json;
        };
        Relationships: [
          {
            foreignKeyName: "order_extra_rate_agreements_extra_fk";
            columns: ["order_extra_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "order_extras";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "order_extra_rate_agreements_order_fk";
            columns: ["order_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "order_extra_rate_agreements_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_extra_rate_agreements_revision_fk";
            columns: ["evidence_revision_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_artifact_revisions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      order_extras: {
        Row: {
          amount_cents: number | null;
          created_at: string;
          decision: Database["public"]["Enums"]["order_extra_decision"];
          evidence_revision_id: string;
          id: string;
          job_id: string | null;
          lead_state: Database["public"]["Enums"]["order_extra_lead_state"];
          organization_id: string;
          price_status: Database["public"]["Enums"]["order_extra_price_status"];
          project_id: string | null;
          updated_at: string;
          version: number;
          work_artifact_id: string;
        };
        Insert: {
          amount_cents?: number | null;
          created_at?: string;
          decision?: Database["public"]["Enums"]["order_extra_decision"];
          evidence_revision_id: string;
          id?: string;
          job_id?: string | null;
          lead_state?: Database["public"]["Enums"]["order_extra_lead_state"];
          organization_id: string;
          price_status?: Database["public"]["Enums"]["order_extra_price_status"];
          project_id?: string | null;
          updated_at?: string;
          version?: number;
          work_artifact_id: string;
        };
        Update: {
          amount_cents?: number | null;
          created_at?: string;
          decision?: Database["public"]["Enums"]["order_extra_decision"];
          evidence_revision_id?: string;
          id?: string;
          job_id?: string | null;
          lead_state?: Database["public"]["Enums"]["order_extra_lead_state"];
          organization_id?: string;
          price_status?: Database["public"]["Enums"]["order_extra_price_status"];
          project_id?: string | null;
          updated_at?: string;
          version?: number;
          work_artifact_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "order_extras_artifact_fk";
            columns: ["work_artifact_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_artifacts";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "order_extras_job_fk";
            columns: ["job_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "order_extras_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_extras_project_fk";
            columns: ["project_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "order_extras_revision_fk";
            columns: ["evidence_revision_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_artifact_revisions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      order_lines: {
        Row: {
          amount_cents: number | null;
          description: string;
          id: string;
          item_id: string | null;
          kind: string;
          name: string;
          number: string | null;
          option: string | null;
          order_id: string;
          organization_id: string;
          position: number;
          price_adjustment: Json | null;
          price_quantity: number | null;
          quantity: number | null;
          replaces: string | null;
          section_number: string;
          section_title: string;
          tax_rate_basis_points: number | null;
          tax_split: Json | null;
          unit: string | null;
          unit_label: string | null;
          unit_price_cents: number | null;
        };
        Insert: {
          amount_cents?: number | null;
          description?: string;
          id?: string;
          item_id?: string | null;
          kind: string;
          name: string;
          number?: string | null;
          option?: string | null;
          order_id: string;
          organization_id: string;
          position: number;
          price_adjustment?: Json | null;
          price_quantity?: number | null;
          quantity?: number | null;
          replaces?: string | null;
          section_number: string;
          section_title: string;
          tax_rate_basis_points?: number | null;
          tax_split?: Json | null;
          unit?: string | null;
          unit_label?: string | null;
          unit_price_cents?: number | null;
        };
        Update: {
          amount_cents?: number | null;
          description?: string;
          id?: string;
          item_id?: string | null;
          kind?: string;
          name?: string;
          number?: string | null;
          option?: string | null;
          order_id?: string;
          organization_id?: string;
          position?: number;
          price_adjustment?: Json | null;
          price_quantity?: number | null;
          quantity?: number | null;
          replaces?: string | null;
          section_number?: string;
          section_title?: string;
          tax_rate_basis_points?: number | null;
          tax_split?: Json | null;
          unit?: string | null;
          unit_label?: string | null;
          unit_price_cents?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "order_lines_item_fk";
            columns: ["item_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "order_lines_order_fk";
            columns: ["order_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "order_lines_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      orders: {
        Row: {
          acceptance_id: string;
          created_at: string;
          created_by: string | null;
          id: string;
          job_id: string | null;
          offer_id: string;
          organization_id: string;
          project_id: string | null;
        };
        Insert: {
          acceptance_id: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          job_id?: string | null;
          offer_id: string;
          organization_id: string;
          project_id?: string | null;
        };
        Update: {
          acceptance_id?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          job_id?: string | null;
          offer_id?: string;
          organization_id?: string;
          project_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "orders_acceptance_fk";
            columns: ["acceptance_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "offer_acceptances";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "orders_job_fk";
            columns: ["job_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "orders_offer_fk";
            columns: ["offer_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "offers";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "orders_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "orders_project_fk";
            columns: ["project_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      organization_capabilities: {
        Row: {
          created_at: string;
          created_by: string | null;
          default_expiry_warning_days: number;
          description: string | null;
          id: string;
          kind: string;
          name: string;
          organization_id: string;
          retired_at: string | null;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          default_expiry_warning_days?: number;
          description?: string | null;
          id?: string;
          kind: string;
          name: string;
          organization_id: string;
          retired_at?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          default_expiry_warning_days?: number;
          description?: string | null;
          id?: string;
          kind?: string;
          name?: string;
          organization_id?: string;
          retired_at?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "organization_capabilities_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organization_closure_days: {
        Row: {
          closure_date: string;
          created_at: string;
          created_by: string | null;
          id: string;
          label: string | null;
          organization_id: string;
        };
        Insert: {
          closure_date: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          label?: string | null;
          organization_id: string;
        };
        Update: {
          closure_date?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          label?: string | null;
          organization_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "organization_closure_days_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organization_export_events: {
        Row: {
          actor_id: string;
          event_payload: Json;
          event_type: string;
          export_id: string;
          id: string;
          occurred_at: string;
          organization_id: string;
          part_id: string | null;
        };
        Insert: {
          actor_id: string;
          event_payload?: Json;
          event_type: string;
          export_id: string;
          id?: string;
          occurred_at?: string;
          organization_id: string;
          part_id?: string | null;
        };
        Update: {
          actor_id?: string;
          event_payload?: Json;
          event_type?: string;
          export_id?: string;
          id?: string;
          occurred_at?: string;
          organization_id?: string;
          part_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "organization_export_events_export_fkey";
            columns: ["export_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "organization_exports";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "organization_export_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organization_export_files: {
        Row: {
          archive_name: string;
          document_id: string | null;
          export_id: string;
          file_bytes: number;
          id: string;
          organization_id: string;
          part_id: string;
          source_path: string;
          version_number: number | null;
        };
        Insert: {
          archive_name: string;
          document_id?: string | null;
          export_id: string;
          file_bytes: number;
          id?: string;
          organization_id: string;
          part_id: string;
          source_path: string;
          version_number?: number | null;
        };
        Update: {
          archive_name?: string;
          document_id?: string | null;
          export_id?: string;
          file_bytes?: number;
          id?: string;
          organization_id?: string;
          part_id?: string;
          source_path?: string;
          version_number?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "organization_export_files_export_fkey";
            columns: ["export_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "organization_exports";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "organization_export_files_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "organization_export_files_part_fkey";
            columns: ["part_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "organization_export_parts";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      organization_export_parts: {
        Row: {
          archive_bytes: number | null;
          archive_path: string;
          build_started_at: string | null;
          built_at: string | null;
          expires_at: string | null;
          export_id: string;
          failure_reason: string | null;
          file_bytes: number;
          file_count: number;
          id: string;
          kind: string;
          organization_id: string;
          part_number: number;
          state: string;
        };
        Insert: {
          archive_bytes?: number | null;
          archive_path: string;
          build_started_at?: string | null;
          built_at?: string | null;
          expires_at?: string | null;
          export_id: string;
          failure_reason?: string | null;
          file_bytes?: number;
          file_count?: number;
          id?: string;
          kind: string;
          organization_id: string;
          part_number: number;
          state?: string;
        };
        Update: {
          archive_bytes?: number | null;
          archive_path?: string;
          build_started_at?: string | null;
          built_at?: string | null;
          expires_at?: string | null;
          export_id?: string;
          failure_reason?: string | null;
          file_bytes?: number;
          file_count?: number;
          id?: string;
          kind?: string;
          organization_id?: string;
          part_number?: number;
          state?: string;
        };
        Relationships: [
          {
            foreignKeyName: "organization_export_parts_export_fkey";
            columns: ["export_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "organization_exports";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "organization_export_parts_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organization_exports: {
        Row: {
          file_bytes: number;
          file_count: number;
          id: string;
          organization_id: string;
          part_count: number;
          requested_at: string;
          requested_by: string;
          updated_at: string;
        };
        Insert: {
          file_bytes: number;
          file_count: number;
          id?: string;
          organization_id: string;
          part_count: number;
          requested_at?: string;
          requested_by: string;
          updated_at?: string;
        };
        Update: {
          file_bytes?: number;
          file_count?: number;
          id?: string;
          organization_id?: string;
          part_count?: number;
          requested_at?: string;
          requested_by?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "organization_exports_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organization_invites: {
        Row: {
          accepted_at: string | null;
          created_at: string;
          email: string;
          expires_at: string;
          id: string;
          invite_code: string;
          invited_role: Database["public"]["Enums"]["org_role"];
          organization_id: string;
          status: Database["public"]["Enums"]["invite_status"];
        };
        Insert: {
          accepted_at?: string | null;
          created_at?: string;
          email: string;
          expires_at?: string;
          id?: string;
          invite_code: string;
          invited_role?: Database["public"]["Enums"]["org_role"];
          organization_id: string;
          status?: Database["public"]["Enums"]["invite_status"];
        };
        Update: {
          accepted_at?: string | null;
          created_at?: string;
          email?: string;
          expires_at?: string;
          id?: string;
          invite_code?: string;
          invited_role?: Database["public"]["Enums"]["org_role"];
          organization_id?: string;
          status?: Database["public"]["Enums"]["invite_status"];
        };
        Relationships: [
          {
            foreignKeyName: "organization_invites_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organization_join_attempts: {
        Row: {
          attempted_at: string;
          id: string;
          user_id: string;
        };
        Insert: {
          attempted_at?: string;
          id?: string;
          user_id: string;
        };
        Update: {
          attempted_at?: string;
          id?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      organization_join_requests: {
        Row: {
          decided_at: string | null;
          decided_by: string | null;
          id: string;
          organization_id: string;
          requested_at: string;
          status: string;
          user_id: string;
        };
        Insert: {
          decided_at?: string | null;
          decided_by?: string | null;
          id?: string;
          organization_id: string;
          requested_at?: string;
          status?: string;
          user_id: string;
        };
        Update: {
          decided_at?: string | null;
          decided_by?: string | null;
          id?: string;
          organization_id?: string;
          requested_at?: string;
          status?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "organization_join_requests_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organization_members: {
        Row: {
          id: string;
          joined_at: string;
          organization_id: string;
          role: Database["public"]["Enums"]["org_role"];
          user_id: string;
        };
        Insert: {
          id?: string;
          joined_at?: string;
          organization_id: string;
          role?: Database["public"]["Enums"]["org_role"];
          user_id: string;
        };
        Update: {
          id?: string;
          joined_at?: string;
          organization_id?: string;
          role?: Database["public"]["Enums"]["org_role"];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "organization_members_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organization_qualification_settings: {
        Row: {
          apprentice_warning_enabled: boolean;
          created_at: string;
          created_by: string | null;
          organization_id: string;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          apprentice_warning_enabled?: boolean;
          created_at?: string;
          created_by?: string | null;
          organization_id: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          apprentice_warning_enabled?: boolean;
          created_at?: string;
          created_by?: string | null;
          organization_id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "organization_qualification_settings_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organization_responsibility_assignments: {
        Row: {
          configuration_id: string;
          created_at: string;
          employee_record_id: string;
          id: string;
          organization_id: string;
          role_snapshot: Database["public"]["Enums"]["org_role"] | null;
          source: Database["public"]["Enums"]["responsibility_assignment_source"];
        };
        Insert: {
          configuration_id: string;
          created_at?: string;
          employee_record_id: string;
          id?: string;
          organization_id: string;
          role_snapshot?: Database["public"]["Enums"]["org_role"] | null;
          source: Database["public"]["Enums"]["responsibility_assignment_source"];
        };
        Update: {
          configuration_id?: string;
          created_at?: string;
          employee_record_id?: string;
          id?: string;
          organization_id?: string;
          role_snapshot?: Database["public"]["Enums"]["org_role"] | null;
          source?: Database["public"]["Enums"]["responsibility_assignment_source"];
        };
        Relationships: [
          {
            foreignKeyName: "organization_responsibility_assignments_configuration_id_fkey";
            columns: ["configuration_id"];
            isOneToOne: false;
            referencedRelation: "organization_responsibility_configurations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "organization_responsibility_assignments_employee_record_id_fkey";
            columns: ["employee_record_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "organization_responsibility_assignments_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organization_responsibility_configurations: {
        Row: {
          created_at: string;
          created_by: string | null;
          effective_from: string;
          id: string;
          mode: Database["public"]["Enums"]["responsibility_configuration_mode"];
          organization_id: string;
          responsibility: Database["public"]["Enums"]["organization_responsibility"];
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          effective_from?: string;
          id?: string;
          mode: Database["public"]["Enums"]["responsibility_configuration_mode"];
          organization_id: string;
          responsibility: Database["public"]["Enums"]["organization_responsibility"];
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          effective_from?: string;
          id?: string;
          mode?: Database["public"]["Enums"]["responsibility_configuration_mode"];
          organization_id?: string;
          responsibility?: Database["public"]["Enums"]["organization_responsibility"];
        };
        Relationships: [
          {
            foreignKeyName: "organization_responsibility_configurations_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organization_responsibility_delegations: {
        Row: {
          created_at: string;
          created_by: string | null;
          delegator_employee_record_id: string;
          id: string;
          note: string | null;
          organization_id: string;
          responsibility: Database["public"]["Enums"]["organization_responsibility"];
          revoked_from: string | null;
          substitute_employee_record_id: string;
          updated_at: string;
          valid_from: string;
          valid_until: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          delegator_employee_record_id: string;
          id?: string;
          note?: string | null;
          organization_id: string;
          responsibility: Database["public"]["Enums"]["organization_responsibility"];
          revoked_from?: string | null;
          substitute_employee_record_id: string;
          updated_at?: string;
          valid_from: string;
          valid_until: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          delegator_employee_record_id?: string;
          id?: string;
          note?: string | null;
          organization_id?: string;
          responsibility?: Database["public"]["Enums"]["organization_responsibility"];
          revoked_from?: string | null;
          substitute_employee_record_id?: string;
          updated_at?: string;
          valid_from?: string;
          valid_until?: string;
        };
        Relationships: [
          {
            foreignKeyName: "organization_responsibility_d_delegator_employee_record_id_fkey";
            columns: ["delegator_employee_record_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "organization_responsibility_d_substitute_employee_record_i_fkey";
            columns: ["substitute_employee_record_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "organization_responsibility_delegations_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organization_responsibility_events: {
        Row: {
          configuration_id: string | null;
          created_at: string;
          created_by: string | null;
          delegation_id: string | null;
          event_payload: Json;
          event_type: string;
          id: string;
          organization_id: string;
          primary_employee_record_id: string | null;
          related_employee_record_id: string | null;
          responsibility: Database["public"]["Enums"]["organization_responsibility"];
        };
        Insert: {
          configuration_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          delegation_id?: string | null;
          event_payload?: Json;
          event_type: string;
          id?: string;
          organization_id: string;
          primary_employee_record_id?: string | null;
          related_employee_record_id?: string | null;
          responsibility: Database["public"]["Enums"]["organization_responsibility"];
        };
        Update: {
          configuration_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          delegation_id?: string | null;
          event_payload?: Json;
          event_type?: string;
          id?: string;
          organization_id?: string;
          primary_employee_record_id?: string | null;
          related_employee_record_id?: string | null;
          responsibility?: Database["public"]["Enums"]["organization_responsibility"];
        };
        Relationships: [
          {
            foreignKeyName: "organization_responsibility_eve_primary_employee_record_id_fkey";
            columns: ["primary_employee_record_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "organization_responsibility_eve_related_employee_record_id_fkey";
            columns: ["related_employee_record_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "organization_responsibility_events_configuration_id_fkey";
            columns: ["configuration_id"];
            isOneToOne: false;
            referencedRelation: "organization_responsibility_configurations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "organization_responsibility_events_delegation_id_fkey";
            columns: ["delegation_id"];
            isOneToOne: false;
            referencedRelation: "organization_responsibility_delegations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "organization_responsibility_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organization_settings: {
        Row: {
          auto_break_duration_minutes: number;
          auto_break_second_duration_minutes: number | null;
          auto_break_second_threshold_minutes: number | null;
          auto_break_threshold_minutes: number;
          break_mode: Database["public"]["Enums"]["time_tracking_break_mode"];
          break_policy_history: Json;
          created_at: string;
          holiday_region: string | null;
          holiday_region_history: Json;
          maintenance_lookahead_days: number;
          organization_id: string;
          updated_at: string;
        };
        Insert: {
          auto_break_duration_minutes?: number;
          auto_break_second_duration_minutes?: number | null;
          auto_break_second_threshold_minutes?: number | null;
          auto_break_threshold_minutes?: number;
          break_mode?: Database["public"]["Enums"]["time_tracking_break_mode"];
          break_policy_history?: Json;
          created_at?: string;
          holiday_region?: string | null;
          holiday_region_history?: Json;
          maintenance_lookahead_days?: number;
          organization_id: string;
          updated_at?: string;
        };
        Update: {
          auto_break_duration_minutes?: number;
          auto_break_second_duration_minutes?: number | null;
          auto_break_second_threshold_minutes?: number | null;
          auto_break_threshold_minutes?: number;
          break_mode?: Database["public"]["Enums"]["time_tracking_break_mode"];
          break_policy_history?: Json;
          created_at?: string;
          holiday_region?: string | null;
          holiday_region_history?: Json;
          maintenance_lookahead_days?: number;
          organization_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "organization_settings_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organization_user_preferences: {
        Row: {
          created_at: string;
          organization_id: string;
          preferences: Json;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          organization_id: string;
          preferences?: Json;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          organization_id?: string;
          preferences?: Json;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "organization_user_preferences_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organizations: {
        Row: {
          admin_id: string;
          created_at: string;
          id: string;
          name: string;
          unique_code: string;
          updated_at: string;
        };
        Insert: {
          admin_id: string;
          created_at?: string;
          id?: string;
          name: string;
          unique_code: string;
          updated_at?: string;
        };
        Update: {
          admin_id?: string;
          created_at?: string;
          id?: string;
          name?: string;
          unique_code?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      payroll_code_mappings: {
        Row: {
          activity_kind:
            | Database["public"]["Enums"]["time_segment_kind"]
            | null;
          created_at: string;
          id: string;
          mapping_version_id: string;
          organization_id: string;
          output_code: string;
          value_kind: Database["public"]["Enums"]["payroll_mapping_value_kind"];
        };
        Insert: {
          activity_kind?:
            | Database["public"]["Enums"]["time_segment_kind"]
            | null;
          created_at?: string;
          id?: string;
          mapping_version_id: string;
          organization_id: string;
          output_code: string;
          value_kind: Database["public"]["Enums"]["payroll_mapping_value_kind"];
        };
        Update: {
          activity_kind?:
            | Database["public"]["Enums"]["time_segment_kind"]
            | null;
          created_at?: string;
          id?: string;
          mapping_version_id?: string;
          organization_id?: string;
          output_code?: string;
          value_kind?: Database["public"]["Enums"]["payroll_mapping_value_kind"];
        };
        Relationships: [
          {
            foreignKeyName: "payroll_code_mappings_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payroll_code_mappings_version_org_fkey";
            columns: ["mapping_version_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "payroll_mapping_versions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      payroll_employee_mappings: {
        Row: {
          created_at: string;
          employee_record_id: string;
          external_employee_reference: string;
          id: string;
          mapping_version_id: string;
          organization_id: string;
        };
        Insert: {
          created_at?: string;
          employee_record_id: string;
          external_employee_reference: string;
          id?: string;
          mapping_version_id: string;
          organization_id: string;
        };
        Update: {
          created_at?: string;
          employee_record_id?: string;
          external_employee_reference?: string;
          id?: string;
          mapping_version_id?: string;
          organization_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "payroll_employee_mappings_employee_org_fkey";
            columns: ["employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "payroll_employee_mappings_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payroll_employee_mappings_version_org_fkey";
            columns: ["mapping_version_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "payroll_mapping_versions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      payroll_export_events: {
        Row: {
          actor_id: string;
          event_payload: Json;
          event_type: string;
          export_id: string;
          id: string;
          occurred_at: string;
          operation_id: string;
          organization_id: string;
        };
        Insert: {
          actor_id: string;
          event_payload?: Json;
          event_type: string;
          export_id: string;
          id?: string;
          occurred_at?: string;
          operation_id: string;
          organization_id: string;
        };
        Update: {
          actor_id?: string;
          event_payload?: Json;
          event_type?: string;
          export_id?: string;
          id?: string;
          occurred_at?: string;
          operation_id?: string;
          organization_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "payroll_export_events_export_org_fkey";
            columns: ["export_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "payroll_exports";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "payroll_export_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      payroll_exports: {
        Row: {
          close_version_id: string;
          content_fingerprint: string;
          created_at: string;
          document_id: string | null;
          failure_reason: string | null;
          generator_version: string;
          id: string;
          mapping_version_id: string;
          operation_id: string;
          organization_id: string;
          period_id: string;
          ready_at: string | null;
          request_hash: string;
          requested_by: string;
          scope: Database["public"]["Enums"]["payroll_export_scope"];
          size_bytes: number | null;
          state: Database["public"]["Enums"]["payroll_export_state"];
          supersedes_export_id: string | null;
          updated_at: string;
          version: number;
          zip_sha256: string | null;
        };
        Insert: {
          close_version_id: string;
          content_fingerprint: string;
          created_at?: string;
          document_id?: string | null;
          failure_reason?: string | null;
          generator_version: string;
          id?: string;
          mapping_version_id: string;
          operation_id: string;
          organization_id: string;
          period_id: string;
          ready_at?: string | null;
          request_hash: string;
          requested_by: string;
          scope?: Database["public"]["Enums"]["payroll_export_scope"];
          size_bytes?: number | null;
          state?: Database["public"]["Enums"]["payroll_export_state"];
          supersedes_export_id?: string | null;
          updated_at?: string;
          version: number;
          zip_sha256?: string | null;
        };
        Update: {
          close_version_id?: string;
          content_fingerprint?: string;
          created_at?: string;
          document_id?: string | null;
          failure_reason?: string | null;
          generator_version?: string;
          id?: string;
          mapping_version_id?: string;
          operation_id?: string;
          organization_id?: string;
          period_id?: string;
          ready_at?: string | null;
          request_hash?: string;
          requested_by?: string;
          scope?: Database["public"]["Enums"]["payroll_export_scope"];
          size_bytes?: number | null;
          state?: Database["public"]["Enums"]["payroll_export_state"];
          supersedes_export_id?: string | null;
          updated_at?: string;
          version?: number;
          zip_sha256?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "payroll_exports_close_org_fkey";
            columns: ["close_version_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_period_close_versions";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "payroll_exports_document_org_fkey";
            columns: ["document_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "payroll_exports_document_org_fkey";
            columns: ["document_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "ordinary_documents";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "payroll_exports_mapping_org_fkey";
            columns: ["mapping_version_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "payroll_mapping_versions";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "payroll_exports_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payroll_exports_period_org_fkey";
            columns: ["period_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_periods";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "payroll_exports_supersedes_org_fkey";
            columns: ["supersedes_export_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "payroll_exports";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      payroll_mapping_profiles: {
        Row: {
          created_at: string;
          created_by: string | null;
          current_version_id: string | null;
          id: string;
          organization_id: string;
          updated_at: string;
          version: number;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          current_version_id?: string | null;
          id?: string;
          organization_id: string;
          updated_at?: string;
          version?: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          current_version_id?: string | null;
          id?: string;
          organization_id?: string;
          updated_at?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "payroll_mapping_profiles_current_version_org_fkey";
            columns: ["current_version_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "payroll_mapping_versions";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "payroll_mapping_profiles_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      payroll_mapping_versions: {
        Row: {
          confirmed_at: string;
          confirmed_by: string;
          generator_compatibility_version: string;
          id: string;
          operation_id: string;
          organization_id: string;
          profile_id: string;
          request_hash: string;
          version: number;
        };
        Insert: {
          confirmed_at?: string;
          confirmed_by: string;
          generator_compatibility_version?: string;
          id?: string;
          operation_id: string;
          organization_id: string;
          profile_id: string;
          request_hash: string;
          version: number;
        };
        Update: {
          confirmed_at?: string;
          confirmed_by?: string;
          generator_compatibility_version?: string;
          id?: string;
          operation_id?: string;
          organization_id?: string;
          profile_id?: string;
          request_hash?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "payroll_mapping_versions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payroll_mapping_versions_profile_org_fkey";
            columns: ["profile_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "payroll_mapping_profiles";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      personnel_access_lifecycles: {
        Row: {
          created_at: string;
          created_by: string | null;
          employee_record_id: string;
          id: string;
          organization_id: string;
          scheduled_for: string | null;
          scheduled_state:
            | Database["public"]["Enums"]["personnel_access_state"]
            | null;
          state: Database["public"]["Enums"]["personnel_access_state"];
          state_effective_at: string;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          employee_record_id: string;
          id?: string;
          organization_id: string;
          scheduled_for?: string | null;
          scheduled_state?:
            | Database["public"]["Enums"]["personnel_access_state"]
            | null;
          state: Database["public"]["Enums"]["personnel_access_state"];
          state_effective_at: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          employee_record_id?: string;
          id?: string;
          organization_id?: string;
          scheduled_for?: string | null;
          scheduled_state?:
            | Database["public"]["Enums"]["personnel_access_state"]
            | null;
          state?: Database["public"]["Enums"]["personnel_access_state"];
          state_effective_at?: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "personnel_access_lifecycles_employee_org_fkey";
            columns: ["employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "personnel_access_lifecycles_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      personnel_access_transitions: {
        Row: {
          access_lifecycle_id: string;
          actor_id: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          created_at: string;
          effective_at: string;
          employee_record_id: string;
          from_state: Database["public"]["Enums"]["personnel_access_state"];
          id: string;
          lifecycle_version: number;
          operation_id: string;
          organization_id: string;
          reason: string;
          request_hash: string;
          to_state: Database["public"]["Enums"]["personnel_access_state"];
          transition_kind: Database["public"]["Enums"]["personnel_access_transition_kind"];
        };
        Insert: {
          access_lifecycle_id: string;
          actor_id?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          effective_at: string;
          employee_record_id: string;
          from_state: Database["public"]["Enums"]["personnel_access_state"];
          id?: string;
          lifecycle_version: number;
          operation_id: string;
          organization_id: string;
          reason: string;
          request_hash: string;
          to_state: Database["public"]["Enums"]["personnel_access_state"];
          transition_kind: Database["public"]["Enums"]["personnel_access_transition_kind"];
        };
        Update: {
          access_lifecycle_id?: string;
          actor_id?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          effective_at?: string;
          employee_record_id?: string;
          from_state?: Database["public"]["Enums"]["personnel_access_state"];
          id?: string;
          lifecycle_version?: number;
          operation_id?: string;
          organization_id?: string;
          reason?: string;
          request_hash?: string;
          to_state?: Database["public"]["Enums"]["personnel_access_state"];
          transition_kind?: Database["public"]["Enums"]["personnel_access_transition_kind"];
        };
        Relationships: [
          {
            foreignKeyName: "personnel_access_transitions_employee_org_fkey";
            columns: ["employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "personnel_access_transitions_lifecycle_org_fkey";
            columns: ["access_lifecycle_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "personnel_access_lifecycles";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "personnel_access_transitions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      personnel_acknowledgements: {
        Row: {
          acknowledged_at: string;
          acknowledged_by: string;
          acknowledgement_kind: Database["public"]["Enums"]["personnel_acknowledgement_kind"];
          document_version_number: number | null;
          employee_record_id: string;
          id: string;
          operation_id: string;
          organization_id: string;
          personnel_document_id: string | null;
          request_hash: string;
          requirement_id: string | null;
          requirement_version: number | null;
          statement: string;
        };
        Insert: {
          acknowledged_at?: string;
          acknowledged_by: string;
          acknowledgement_kind: Database["public"]["Enums"]["personnel_acknowledgement_kind"];
          document_version_number?: number | null;
          employee_record_id: string;
          id?: string;
          operation_id: string;
          organization_id: string;
          personnel_document_id?: string | null;
          request_hash: string;
          requirement_id?: string | null;
          requirement_version?: number | null;
          statement: string;
        };
        Update: {
          acknowledged_at?: string;
          acknowledged_by?: string;
          acknowledgement_kind?: Database["public"]["Enums"]["personnel_acknowledgement_kind"];
          document_version_number?: number | null;
          employee_record_id?: string;
          id?: string;
          operation_id?: string;
          organization_id?: string;
          personnel_document_id?: string | null;
          request_hash?: string;
          requirement_id?: string | null;
          requirement_version?: number | null;
          statement?: string;
        };
        Relationships: [
          {
            foreignKeyName: "personnel_acknowledgements_document_org_fkey";
            columns: ["personnel_document_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "personnel_documents";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "personnel_acknowledgements_employee_org_fkey";
            columns: ["employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "personnel_acknowledgements_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "personnel_acknowledgements_requirement_org_fkey";
            columns: ["requirement_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "personnel_onboarding_requirements";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      personnel_document_releases: {
        Row: {
          document_version_number: number;
          employee_record_id: string;
          id: string;
          operation_id: string;
          organization_id: string;
          personnel_document_id: string;
          released_at: string;
          released_by: string | null;
          request_hash: string;
          revoke_reason: string | null;
          revoked_at: string | null;
          revoked_by: string | null;
        };
        Insert: {
          document_version_number: number;
          employee_record_id: string;
          id?: string;
          operation_id: string;
          organization_id: string;
          personnel_document_id: string;
          released_at?: string;
          released_by?: string | null;
          request_hash: string;
          revoke_reason?: string | null;
          revoked_at?: string | null;
          revoked_by?: string | null;
        };
        Update: {
          document_version_number?: number;
          employee_record_id?: string;
          id?: string;
          operation_id?: string;
          organization_id?: string;
          personnel_document_id?: string;
          released_at?: string;
          released_by?: string | null;
          request_hash?: string;
          revoke_reason?: string | null;
          revoked_at?: string | null;
          revoked_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "personnel_document_releases_document_org_fkey";
            columns: ["personnel_document_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "personnel_documents";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "personnel_document_releases_employee_org_fkey";
            columns: ["employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "personnel_document_releases_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      personnel_documents: {
        Row: {
          access_class: Database["public"]["Enums"]["personnel_document_access_class"];
          classified_at: string;
          classified_by: string | null;
          document_id: string;
          document_type: string;
          employee_record_id: string;
          evidence_state: Database["public"]["Enums"]["personnel_document_evidence_state"];
          id: string;
          organization_id: string;
          updated_at: string;
          updated_by: string | null;
          valid_until: string | null;
          version: number;
        };
        Insert: {
          access_class: Database["public"]["Enums"]["personnel_document_access_class"];
          classified_at?: string;
          classified_by?: string | null;
          document_id: string;
          document_type: string;
          employee_record_id: string;
          evidence_state?: Database["public"]["Enums"]["personnel_document_evidence_state"];
          id?: string;
          organization_id: string;
          updated_at?: string;
          updated_by?: string | null;
          valid_until?: string | null;
          version?: number;
        };
        Update: {
          access_class?: Database["public"]["Enums"]["personnel_document_access_class"];
          classified_at?: string;
          classified_by?: string | null;
          document_id?: string;
          document_type?: string;
          employee_record_id?: string;
          evidence_state?: Database["public"]["Enums"]["personnel_document_evidence_state"];
          id?: string;
          organization_id?: string;
          updated_at?: string;
          updated_by?: string | null;
          valid_until?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "personnel_documents_document_org_fkey";
            columns: ["document_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "personnel_documents_document_org_fkey";
            columns: ["document_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "ordinary_documents";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "personnel_documents_employee_org_fkey";
            columns: ["employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "personnel_documents_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      personnel_employment_lifecycles: {
        Row: {
          created_at: string;
          created_by: string | null;
          employee_record_id: string;
          id: string;
          organization_id: string;
          replaced_entry_date: string | null;
          replaced_exit_date: string | null;
          scheduled_for: string | null;
          scheduled_state:
            | Database["public"]["Enums"]["personnel_employment_state"]
            | null;
          state: Database["public"]["Enums"]["personnel_employment_state"];
          state_effective_on: string;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          employee_record_id: string;
          id?: string;
          organization_id: string;
          replaced_entry_date?: string | null;
          replaced_exit_date?: string | null;
          scheduled_for?: string | null;
          scheduled_state?:
            | Database["public"]["Enums"]["personnel_employment_state"]
            | null;
          state: Database["public"]["Enums"]["personnel_employment_state"];
          state_effective_on: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          employee_record_id?: string;
          id?: string;
          organization_id?: string;
          replaced_entry_date?: string | null;
          replaced_exit_date?: string | null;
          scheduled_for?: string | null;
          scheduled_state?:
            | Database["public"]["Enums"]["personnel_employment_state"]
            | null;
          state?: Database["public"]["Enums"]["personnel_employment_state"];
          state_effective_on?: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "personnel_employment_lifecycles_employee_org_fkey";
            columns: ["employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "personnel_employment_lifecycles_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      personnel_employment_transitions: {
        Row: {
          actor_id: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          created_at: string;
          effective_on: string;
          employee_record_id: string;
          employment_lifecycle_id: string;
          from_state: Database["public"]["Enums"]["personnel_employment_state"];
          id: string;
          lifecycle_version: number;
          operation_id: string;
          organization_id: string;
          reason: string;
          request_hash: string;
          to_state: Database["public"]["Enums"]["personnel_employment_state"];
          transition_kind: Database["public"]["Enums"]["personnel_employment_transition_kind"];
          unresolved_work: Json;
        };
        Insert: {
          actor_id?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          effective_on: string;
          employee_record_id: string;
          employment_lifecycle_id: string;
          from_state: Database["public"]["Enums"]["personnel_employment_state"];
          id?: string;
          lifecycle_version: number;
          operation_id: string;
          organization_id: string;
          reason: string;
          request_hash: string;
          to_state: Database["public"]["Enums"]["personnel_employment_state"];
          transition_kind: Database["public"]["Enums"]["personnel_employment_transition_kind"];
          unresolved_work?: Json;
        };
        Update: {
          actor_id?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          effective_on?: string;
          employee_record_id?: string;
          employment_lifecycle_id?: string;
          from_state?: Database["public"]["Enums"]["personnel_employment_state"];
          id?: string;
          lifecycle_version?: number;
          operation_id?: string;
          organization_id?: string;
          reason?: string;
          request_hash?: string;
          to_state?: Database["public"]["Enums"]["personnel_employment_state"];
          transition_kind?: Database["public"]["Enums"]["personnel_employment_transition_kind"];
          unresolved_work?: Json;
        };
        Relationships: [
          {
            foreignKeyName: "personnel_employment_transitions_employee_org_fkey";
            columns: ["employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "personnel_employment_transitions_lifecycle_org_fkey";
            columns: ["employment_lifecycle_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "personnel_employment_lifecycles";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "personnel_employment_transitions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      personnel_lifecycle_operations: {
        Row: {
          actor_id: string | null;
          created_at: string;
          id: string;
          operation_id: string;
          operation_kind: string;
          organization_id: string;
          request_hash: string;
          result_id: string | null;
        };
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          id?: string;
          operation_id: string;
          operation_kind: string;
          organization_id: string;
          request_hash: string;
          result_id?: string | null;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          id?: string;
          operation_id?: string;
          operation_kind?: string;
          organization_id?: string;
          request_hash?: string;
          result_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "personnel_lifecycle_operations_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      personnel_onboarding_plans: {
        Row: {
          created_at: string;
          created_by: string | null;
          employee_record_id: string;
          id: string;
          name: string;
          organization_id: string;
          state: Database["public"]["Enums"]["personnel_onboarding_plan_state"];
          target_start_date: string | null;
          template_version_id: string | null;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          employee_record_id: string;
          id?: string;
          name: string;
          organization_id: string;
          state?: Database["public"]["Enums"]["personnel_onboarding_plan_state"];
          target_start_date?: string | null;
          template_version_id?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          employee_record_id?: string;
          id?: string;
          name?: string;
          organization_id?: string;
          state?: Database["public"]["Enums"]["personnel_onboarding_plan_state"];
          target_start_date?: string | null;
          template_version_id?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "personnel_onboarding_plans_employee_org_fkey";
            columns: ["employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "personnel_onboarding_plans_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "personnel_onboarding_plans_template_org_fkey";
            columns: ["template_version_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "personnel_onboarding_template_versions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      personnel_onboarding_requirements: {
        Row: {
          blocker_reason: string | null;
          blocks_access: boolean;
          created_at: string;
          created_by: string | null;
          description: string | null;
          due_date: string | null;
          employee_record_id: string;
          id: string;
          is_required: boolean;
          organization_id: string;
          owner_employee_record_id: string | null;
          plan_id: string;
          requirement_type: Database["public"]["Enums"]["personnel_requirement_type"];
          sort_order: number;
          source_template_item_id: string | null;
          state: Database["public"]["Enums"]["personnel_requirement_state"];
          title: string;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        Insert: {
          blocker_reason?: string | null;
          blocks_access?: boolean;
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          due_date?: string | null;
          employee_record_id: string;
          id?: string;
          is_required?: boolean;
          organization_id: string;
          owner_employee_record_id?: string | null;
          plan_id: string;
          requirement_type: Database["public"]["Enums"]["personnel_requirement_type"];
          sort_order: number;
          source_template_item_id?: string | null;
          state?: Database["public"]["Enums"]["personnel_requirement_state"];
          title: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Update: {
          blocker_reason?: string | null;
          blocks_access?: boolean;
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          due_date?: string | null;
          employee_record_id?: string;
          id?: string;
          is_required?: boolean;
          organization_id?: string;
          owner_employee_record_id?: string | null;
          plan_id?: string;
          requirement_type?: Database["public"]["Enums"]["personnel_requirement_type"];
          sort_order?: number;
          source_template_item_id?: string | null;
          state?: Database["public"]["Enums"]["personnel_requirement_state"];
          title?: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "personnel_onboarding_requirements_employee_org_fkey";
            columns: ["employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "personnel_onboarding_requirements_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "personnel_onboarding_requirements_owner_org_fkey";
            columns: ["owner_employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "personnel_onboarding_requirements_plan_org_fkey";
            columns: ["plan_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "personnel_onboarding_plans";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "personnel_onboarding_requirements_source_template_item_id_fkey";
            columns: ["source_template_item_id"];
            isOneToOne: false;
            referencedRelation: "personnel_onboarding_template_items";
            referencedColumns: ["id"];
          },
        ];
      };
      personnel_onboarding_template_items: {
        Row: {
          blocks_access: boolean;
          created_at: string;
          description: string | null;
          due_offset_days: number | null;
          id: string;
          is_required: boolean;
          organization_id: string;
          requirement_type: Database["public"]["Enums"]["personnel_requirement_type"];
          sort_order: number;
          template_version_id: string;
          title: string;
        };
        Insert: {
          blocks_access?: boolean;
          created_at?: string;
          description?: string | null;
          due_offset_days?: number | null;
          id?: string;
          is_required?: boolean;
          organization_id: string;
          requirement_type: Database["public"]["Enums"]["personnel_requirement_type"];
          sort_order: number;
          template_version_id: string;
          title: string;
        };
        Update: {
          blocks_access?: boolean;
          created_at?: string;
          description?: string | null;
          due_offset_days?: number | null;
          id?: string;
          is_required?: boolean;
          organization_id?: string;
          requirement_type?: Database["public"]["Enums"]["personnel_requirement_type"];
          sort_order?: number;
          template_version_id?: string;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: "personnel_onboarding_template_items_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "personnel_onboarding_template_items_version_org_fkey";
            columns: ["template_version_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "personnel_onboarding_template_versions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      personnel_onboarding_template_versions: {
        Row: {
          description: string | null;
          id: string;
          name: string;
          operation_id: string;
          organization_id: string;
          published_at: string;
          published_by: string | null;
          request_hash: string;
          template_id: string;
          version_number: number;
        };
        Insert: {
          description?: string | null;
          id?: string;
          name: string;
          operation_id: string;
          organization_id: string;
          published_at?: string;
          published_by?: string | null;
          request_hash: string;
          template_id: string;
          version_number: number;
        };
        Update: {
          description?: string | null;
          id?: string;
          name?: string;
          operation_id?: string;
          organization_id?: string;
          published_at?: string;
          published_by?: string | null;
          request_hash?: string;
          template_id?: string;
          version_number?: number;
        };
        Relationships: [
          {
            foreignKeyName: "personnel_onboarding_template_versions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "personnel_onboarding_template_versions_template_org_fkey";
            columns: ["template_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "personnel_onboarding_templates";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      personnel_onboarding_templates: {
        Row: {
          created_at: string;
          created_by: string | null;
          current_version_number: number;
          description: string | null;
          id: string;
          name: string;
          organization_id: string;
          state: Database["public"]["Enums"]["personnel_template_state"];
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          current_version_number?: number;
          description?: string | null;
          id?: string;
          name: string;
          organization_id: string;
          state?: Database["public"]["Enums"]["personnel_template_state"];
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          current_version_number?: number;
          description?: string | null;
          id?: string;
          name?: string;
          organization_id?: string;
          state?: Database["public"]["Enums"]["personnel_template_state"];
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "personnel_onboarding_templates_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      personnel_requirement_references: {
        Row: {
          access_lifecycle_id: string | null;
          acknowledgement_id: string | null;
          added_by: string | null;
          created_at: string;
          employee_capability_id: string | null;
          employment_condition_id: string | null;
          id: string;
          organization_id: string;
          personnel_document_id: string | null;
          requirement_id: string;
          team_membership_id: string | null;
          work_schedule_id: string | null;
        };
        Insert: {
          access_lifecycle_id?: string | null;
          acknowledgement_id?: string | null;
          added_by?: string | null;
          created_at?: string;
          employee_capability_id?: string | null;
          employment_condition_id?: string | null;
          id?: string;
          organization_id: string;
          personnel_document_id?: string | null;
          requirement_id: string;
          team_membership_id?: string | null;
          work_schedule_id?: string | null;
        };
        Update: {
          access_lifecycle_id?: string | null;
          acknowledgement_id?: string | null;
          added_by?: string | null;
          created_at?: string;
          employee_capability_id?: string | null;
          employment_condition_id?: string | null;
          id?: string;
          organization_id?: string;
          personnel_document_id?: string | null;
          requirement_id?: string;
          team_membership_id?: string | null;
          work_schedule_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "personnel_requirement_references_access_lifecycle_id_fkey";
            columns: ["access_lifecycle_id"];
            isOneToOne: false;
            referencedRelation: "personnel_access_lifecycles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "personnel_requirement_references_acknowledgement_id_fkey";
            columns: ["acknowledgement_id"];
            isOneToOne: false;
            referencedRelation: "personnel_acknowledgements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "personnel_requirement_references_employee_capability_id_fkey";
            columns: ["employee_capability_id"];
            isOneToOne: false;
            referencedRelation: "employee_capabilities";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "personnel_requirement_references_employment_condition_id_fkey";
            columns: ["employment_condition_id"];
            isOneToOne: false;
            referencedRelation: "employment_conditions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "personnel_requirement_references_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "personnel_requirement_references_personnel_document_id_fkey";
            columns: ["personnel_document_id"];
            isOneToOne: false;
            referencedRelation: "personnel_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "personnel_requirement_references_requirement_org_fkey";
            columns: ["requirement_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "personnel_onboarding_requirements";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "personnel_requirement_references_team_membership_id_fkey";
            columns: ["team_membership_id"];
            isOneToOne: false;
            referencedRelation: "team_memberships";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "personnel_requirement_references_work_schedule_id_fkey";
            columns: ["work_schedule_id"];
            isOneToOne: false;
            referencedRelation: "work_schedules";
            referencedColumns: ["id"];
          },
        ];
      };
      planning_customer_commitment_events: {
        Row: {
          commitment_id: string;
          created_at: string;
          created_by: string | null;
          event_type: string;
          id: string;
          organization_id: string;
          payload: Json | null;
          reason: string | null;
        };
        Insert: {
          commitment_id: string;
          created_at?: string;
          created_by?: string | null;
          event_type: string;
          id?: string;
          organization_id: string;
          payload?: Json | null;
          reason?: string | null;
        };
        Update: {
          commitment_id?: string;
          created_at?: string;
          created_by?: string | null;
          event_type?: string;
          id?: string;
          organization_id?: string;
          payload?: Json | null;
          reason?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "planning_customer_commitment_events_commitment_id_fkey";
            columns: ["commitment_id"];
            isOneToOne: false;
            referencedRelation: "planning_customer_commitments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_customer_commitment_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      planning_customer_commitments: {
        Row: {
          committed_date: string;
          contact_id: string | null;
          id: string;
          occurrence_id: string;
          organization_id: string;
          recorded_at: string;
          recorded_by: string | null;
          source: Database["public"]["Enums"]["customer_commitment_source"];
          status: Database["public"]["Enums"]["customer_commitment_status"];
          status_changed_at: string | null;
          status_changed_by: string | null;
          supersedes_id: string | null;
          window_end_time: string | null;
          window_start_time: string | null;
          withdrawal_reason: string | null;
        };
        Insert: {
          committed_date: string;
          contact_id?: string | null;
          id?: string;
          occurrence_id: string;
          organization_id: string;
          recorded_at?: string;
          recorded_by?: string | null;
          source: Database["public"]["Enums"]["customer_commitment_source"];
          status?: Database["public"]["Enums"]["customer_commitment_status"];
          status_changed_at?: string | null;
          status_changed_by?: string | null;
          supersedes_id?: string | null;
          window_end_time?: string | null;
          window_start_time?: string | null;
          withdrawal_reason?: string | null;
        };
        Update: {
          committed_date?: string;
          contact_id?: string | null;
          id?: string;
          occurrence_id?: string;
          organization_id?: string;
          recorded_at?: string;
          recorded_by?: string | null;
          source?: Database["public"]["Enums"]["customer_commitment_source"];
          status?: Database["public"]["Enums"]["customer_commitment_status"];
          status_changed_at?: string | null;
          status_changed_by?: string | null;
          supersedes_id?: string | null;
          window_end_time?: string | null;
          window_start_time?: string | null;
          withdrawal_reason?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "planning_customer_commitments_contact_id_fkey";
            columns: ["contact_id"];
            isOneToOne: false;
            referencedRelation: "client_contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_customer_commitments_occurrence_id_fkey";
            columns: ["occurrence_id"];
            isOneToOne: false;
            referencedRelation: "planning_occurrences";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_customer_commitments_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_customer_commitments_supersedes_id_fkey";
            columns: ["supersedes_id"];
            isOneToOne: false;
            referencedRelation: "planning_customer_commitments";
            referencedColumns: ["id"];
          },
        ];
      };
      planning_dispatch_acknowledgements: {
        Row: {
          acted_by: string | null;
          carried_from_acknowledgement_id: string | null;
          challenge_resolution: string | null;
          challenge_resolution_reason: string | null;
          challenge_resolved_at: string | null;
          challenge_resolved_by: string | null;
          created_at: string;
          dispatch_id: string;
          employee_record_id: string;
          id: string;
          organization_id: string;
          reason: string | null;
          revision_id: string;
          state: Database["public"]["Enums"]["dispatch_acknowledgement_state"];
        };
        Insert: {
          acted_by?: string | null;
          carried_from_acknowledgement_id?: string | null;
          challenge_resolution?: string | null;
          challenge_resolution_reason?: string | null;
          challenge_resolved_at?: string | null;
          challenge_resolved_by?: string | null;
          created_at?: string;
          dispatch_id: string;
          employee_record_id: string;
          id?: string;
          organization_id: string;
          reason?: string | null;
          revision_id: string;
          state: Database["public"]["Enums"]["dispatch_acknowledgement_state"];
        };
        Update: {
          acted_by?: string | null;
          carried_from_acknowledgement_id?: string | null;
          challenge_resolution?: string | null;
          challenge_resolution_reason?: string | null;
          challenge_resolved_at?: string | null;
          challenge_resolved_by?: string | null;
          created_at?: string;
          dispatch_id?: string;
          employee_record_id?: string;
          id?: string;
          organization_id?: string;
          reason?: string | null;
          revision_id?: string;
          state?: Database["public"]["Enums"]["dispatch_acknowledgement_state"];
        };
        Relationships: [
          {
            foreignKeyName: "planning_dispatch_acknowledge_carried_from_acknowledgement_fkey";
            columns: ["carried_from_acknowledgement_id"];
            isOneToOne: false;
            referencedRelation: "planning_dispatch_acknowledgements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_dispatch_acknowledgements_dispatch_id_fkey";
            columns: ["dispatch_id"];
            isOneToOne: false;
            referencedRelation: "planning_dispatches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_dispatch_acknowledgements_employee_record_id_fkey";
            columns: ["employee_record_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_dispatch_acknowledgements_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_dispatch_acknowledgements_revision_id_fkey";
            columns: ["revision_id"];
            isOneToOne: false;
            referencedRelation: "planning_dispatch_revisions";
            referencedColumns: ["id"];
          },
        ];
      };
      planning_dispatch_events: {
        Row: {
          created_at: string;
          created_by: string | null;
          dispatch_id: string;
          event_type: string;
          id: string;
          organization_id: string;
          payload: Json | null;
          reason: string | null;
          revision_id: string | null;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          dispatch_id: string;
          event_type: string;
          id?: string;
          organization_id: string;
          payload?: Json | null;
          reason?: string | null;
          revision_id?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          dispatch_id?: string;
          event_type?: string;
          id?: string;
          organization_id?: string;
          payload?: Json | null;
          reason?: string | null;
          revision_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "planning_dispatch_events_dispatch_id_fkey";
            columns: ["dispatch_id"];
            isOneToOne: false;
            referencedRelation: "planning_dispatches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_dispatch_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_dispatch_events_revision_id_fkey";
            columns: ["revision_id"];
            isOneToOne: false;
            referencedRelation: "planning_dispatch_revisions";
            referencedColumns: ["id"];
          },
        ];
      };
      planning_dispatch_recipients: {
        Row: {
          created_at: string;
          dispatch_id: string;
          employee_record_id: string;
          id: string;
          organization_id: string;
          revision_id: string;
        };
        Insert: {
          created_at?: string;
          dispatch_id: string;
          employee_record_id: string;
          id?: string;
          organization_id: string;
          revision_id: string;
        };
        Update: {
          created_at?: string;
          dispatch_id?: string;
          employee_record_id?: string;
          id?: string;
          organization_id?: string;
          revision_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "planning_dispatch_recipients_dispatch_id_fkey";
            columns: ["dispatch_id"];
            isOneToOne: false;
            referencedRelation: "planning_dispatches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_dispatch_recipients_employee_record_id_fkey";
            columns: ["employee_record_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_dispatch_recipients_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_dispatch_recipients_revision_id_fkey";
            columns: ["revision_id"];
            isOneToOne: false;
            referencedRelation: "planning_dispatch_revisions";
            referencedColumns: ["id"];
          },
        ];
      };
      planning_dispatch_revisions: {
        Row: {
          change_kind: Database["public"]["Enums"]["dispatch_change_kind"];
          created_at: string;
          created_by: string | null;
          dispatch_id: string;
          dispatch_note: string | null;
          id: string;
          job_id: string | null;
          location_text: string | null;
          material_fingerprint: string;
          occurrence_id: string | null;
          organization_id: string;
          planned_end_at: string | null;
          planned_end_date_exclusive: string | null;
          planned_start_at: string | null;
          planned_start_date: string | null;
          readiness_fingerprint: string | null;
          readiness_snapshot: Json | null;
          revision_number: number;
          site_id: string | null;
        };
        Insert: {
          change_kind: Database["public"]["Enums"]["dispatch_change_kind"];
          created_at?: string;
          created_by?: string | null;
          dispatch_id: string;
          dispatch_note?: string | null;
          id?: string;
          job_id?: string | null;
          location_text?: string | null;
          material_fingerprint: string;
          occurrence_id?: string | null;
          organization_id: string;
          planned_end_at?: string | null;
          planned_end_date_exclusive?: string | null;
          planned_start_at?: string | null;
          planned_start_date?: string | null;
          readiness_fingerprint?: string | null;
          readiness_snapshot?: Json | null;
          revision_number: number;
          site_id?: string | null;
        };
        Update: {
          change_kind?: Database["public"]["Enums"]["dispatch_change_kind"];
          created_at?: string;
          created_by?: string | null;
          dispatch_id?: string;
          dispatch_note?: string | null;
          id?: string;
          job_id?: string | null;
          location_text?: string | null;
          material_fingerprint?: string;
          occurrence_id?: string | null;
          organization_id?: string;
          planned_end_at?: string | null;
          planned_end_date_exclusive?: string | null;
          planned_start_at?: string | null;
          planned_start_date?: string | null;
          readiness_fingerprint?: string | null;
          readiness_snapshot?: Json | null;
          revision_number?: number;
          site_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "planning_dispatch_revisions_dispatch_id_fkey";
            columns: ["dispatch_id"];
            isOneToOne: false;
            referencedRelation: "planning_dispatches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_dispatch_revisions_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_dispatch_revisions_occurrence_id_fkey";
            columns: ["occurrence_id"];
            isOneToOne: false;
            referencedRelation: "planning_occurrences";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_dispatch_revisions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_dispatch_revisions_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "client_sites";
            referencedColumns: ["id"];
          },
        ];
      };
      planning_dispatches: {
        Row: {
          created_at: string;
          created_by: string | null;
          creation_request_id: string | null;
          current_revision_id: string | null;
          id: string;
          job_id: string | null;
          occurrence_id: string | null;
          organization_id: string;
          status: Database["public"]["Enums"]["dispatch_status"];
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          creation_request_id?: string | null;
          current_revision_id?: string | null;
          id?: string;
          job_id?: string | null;
          occurrence_id?: string | null;
          organization_id: string;
          status?: Database["public"]["Enums"]["dispatch_status"];
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          creation_request_id?: string | null;
          current_revision_id?: string | null;
          id?: string;
          job_id?: string | null;
          occurrence_id?: string | null;
          organization_id?: string;
          status?: Database["public"]["Enums"]["dispatch_status"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "planning_dispatches_current_revision_fkey";
            columns: ["current_revision_id"];
            isOneToOne: false;
            referencedRelation: "planning_dispatch_revisions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_dispatches_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_dispatches_occurrence_id_fkey";
            columns: ["occurrence_id"];
            isOneToOne: false;
            referencedRelation: "planning_occurrences";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_dispatches_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      planning_events: {
        Row: {
          after_state: Json | null;
          before_state: Json | null;
          created_at: string;
          created_by: string | null;
          event_type: string;
          id: string;
          mutation_scope: string;
          occurrence_id: string | null;
          organization_id: string;
          reason: string | null;
          series_id: string | null;
        };
        Insert: {
          after_state?: Json | null;
          before_state?: Json | null;
          created_at?: string;
          created_by?: string | null;
          event_type: string;
          id?: string;
          mutation_scope: string;
          occurrence_id?: string | null;
          organization_id: string;
          reason?: string | null;
          series_id?: string | null;
        };
        Update: {
          after_state?: Json | null;
          before_state?: Json | null;
          created_at?: string;
          created_by?: string | null;
          event_type?: string;
          id?: string;
          mutation_scope?: string;
          occurrence_id?: string | null;
          organization_id?: string;
          reason?: string | null;
          series_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "planning_events_occurrence_id_fkey";
            columns: ["occurrence_id"];
            isOneToOne: false;
            referencedRelation: "planning_occurrences";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_events_series_id_fkey";
            columns: ["series_id"];
            isOneToOne: false;
            referencedRelation: "planning_series";
            referencedColumns: ["id"];
          },
        ];
      };
      planning_occurrence_assessments: {
        Row: {
          capacity_fingerprint: string;
          capacity_snapshot: Json;
          created_at: string;
          created_by: string | null;
          id: string;
          occurrence_id: string;
          operation_assessment_id: string | null;
          organization_id: string;
          override_reason: string | null;
          qualification_fingerprint: string;
          qualification_snapshot: Json;
          selected_employee_record_ids: string[];
          team_source_ids: string[];
        };
        Insert: {
          capacity_fingerprint: string;
          capacity_snapshot?: Json;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          occurrence_id: string;
          operation_assessment_id?: string | null;
          organization_id: string;
          override_reason?: string | null;
          qualification_fingerprint: string;
          qualification_snapshot?: Json;
          selected_employee_record_ids?: string[];
          team_source_ids?: string[];
        };
        Update: {
          capacity_fingerprint?: string;
          capacity_snapshot?: Json;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          occurrence_id?: string;
          operation_assessment_id?: string | null;
          organization_id?: string;
          override_reason?: string | null;
          qualification_fingerprint?: string;
          qualification_snapshot?: Json;
          selected_employee_record_ids?: string[];
          team_source_ids?: string[];
        };
        Relationships: [
          {
            foreignKeyName: "planning_occurrence_assessments_occurrence_id_fkey";
            columns: ["occurrence_id"];
            isOneToOne: false;
            referencedRelation: "planning_occurrences";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_occurrence_assessments_operation_assessment_id_fkey";
            columns: ["operation_assessment_id"];
            isOneToOne: false;
            referencedRelation: "planning_operation_assessments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_occurrence_assessments_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      planning_occurrence_assignments: {
        Row: {
          assigned_at: string;
          assigned_by: string | null;
          employee_record_id: string;
          id: string;
          occurrence_id: string;
          organization_id: string;
          team_source_id: string | null;
        };
        Insert: {
          assigned_at?: string;
          assigned_by?: string | null;
          employee_record_id: string;
          id?: string;
          occurrence_id: string;
          organization_id: string;
          team_source_id?: string | null;
        };
        Update: {
          assigned_at?: string;
          assigned_by?: string | null;
          employee_record_id?: string;
          id?: string;
          occurrence_id?: string;
          organization_id?: string;
          team_source_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "planning_occurrence_assignments_employee_record_id_fkey";
            columns: ["employee_record_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_occurrence_assignments_occurrence_id_fkey";
            columns: ["occurrence_id"];
            isOneToOne: false;
            referencedRelation: "planning_occurrences";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_occurrence_assignments_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_occurrence_assignments_team_source_id_fkey";
            columns: ["team_source_id"];
            isOneToOne: false;
            referencedRelation: "teams";
            referencedColumns: ["id"];
          },
        ];
      };
      planning_occurrences: {
        Row: {
          created_at: string;
          created_by: string | null;
          creation_request_id: string | null;
          description: string | null;
          dst_resolution: string;
          end_at: string | null;
          end_date_exclusive: string | null;
          entry_kind: Database["public"]["Enums"]["planning_entry_kind"];
          id: string;
          internal_type:
            | Database["public"]["Enums"]["planning_internal_type"]
            | null;
          is_exception: boolean;
          job_id: string | null;
          legacy_source_job_id: string | null;
          location: string | null;
          organization_id: string;
          original_start_local: string | null;
          series_id: string | null;
          series_lineage_id: string | null;
          start_at: string | null;
          start_date: string | null;
          status: Database["public"]["Enums"]["planning_occurrence_status"];
          time_kind: Database["public"]["Enums"]["planning_time_kind"];
          timezone: string;
          title: string | null;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          creation_request_id?: string | null;
          description?: string | null;
          dst_resolution?: string;
          end_at?: string | null;
          end_date_exclusive?: string | null;
          entry_kind: Database["public"]["Enums"]["planning_entry_kind"];
          id?: string;
          internal_type?:
            | Database["public"]["Enums"]["planning_internal_type"]
            | null;
          is_exception?: boolean;
          job_id?: string | null;
          legacy_source_job_id?: string | null;
          location?: string | null;
          organization_id: string;
          original_start_local?: string | null;
          series_id?: string | null;
          series_lineage_id?: string | null;
          start_at?: string | null;
          start_date?: string | null;
          status?: Database["public"]["Enums"]["planning_occurrence_status"];
          time_kind: Database["public"]["Enums"]["planning_time_kind"];
          timezone?: string;
          title?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          creation_request_id?: string | null;
          description?: string | null;
          dst_resolution?: string;
          end_at?: string | null;
          end_date_exclusive?: string | null;
          entry_kind?: Database["public"]["Enums"]["planning_entry_kind"];
          id?: string;
          internal_type?:
            | Database["public"]["Enums"]["planning_internal_type"]
            | null;
          is_exception?: boolean;
          job_id?: string | null;
          legacy_source_job_id?: string | null;
          location?: string | null;
          organization_id?: string;
          original_start_local?: string | null;
          series_id?: string | null;
          series_lineage_id?: string | null;
          start_at?: string | null;
          start_date?: string | null;
          status?: Database["public"]["Enums"]["planning_occurrence_status"];
          time_kind?: Database["public"]["Enums"]["planning_time_kind"];
          timezone?: string;
          title?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "planning_occurrences_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_occurrences_legacy_source_job_id_fkey";
            columns: ["legacy_source_job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_occurrences_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_occurrences_series_id_fkey";
            columns: ["series_id"];
            isOneToOne: false;
            referencedRelation: "planning_series";
            referencedColumns: ["id"];
          },
        ];
      };
      planning_operation_assessments: {
        Row: {
          capacity_snapshot: Json;
          created_at: string;
          created_by: string | null;
          id: string;
          organization_id: string;
          qualification_snapshot: Json;
        };
        Insert: {
          capacity_snapshot: Json;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          organization_id: string;
          qualification_snapshot: Json;
        };
        Update: {
          capacity_snapshot?: Json;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          organization_id?: string;
          qualification_snapshot?: Json;
        };
        Relationships: [
          {
            foreignKeyName: "planning_operation_assessments_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      planning_series: {
        Row: {
          created_at: string;
          created_by: string | null;
          creation_request_id: string | null;
          description: string | null;
          duration_days: number | null;
          duration_minutes: number | null;
          entry_kind: Database["public"]["Enums"]["planning_entry_kind"];
          generated_through_local: string | null;
          id: string;
          internal_type:
            | Database["public"]["Enums"]["planning_internal_type"]
            | null;
          job_id: string | null;
          lineage_id: string;
          location: string | null;
          month_day: number | null;
          occurrence_count: number | null;
          organization_id: string;
          previous_series_id: string | null;
          recurrence_frequency: string;
          recurrence_interval: number;
          segment_end_before_local: string | null;
          segment_start_local: string;
          starts_at_local: string;
          time_kind: Database["public"]["Enums"]["planning_time_kind"];
          timezone: string;
          title: string | null;
          until_local_date: string | null;
          updated_at: string;
          updated_by: string | null;
          weekdays: number[] | null;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          creation_request_id?: string | null;
          description?: string | null;
          duration_days?: number | null;
          duration_minutes?: number | null;
          entry_kind: Database["public"]["Enums"]["planning_entry_kind"];
          generated_through_local?: string | null;
          id?: string;
          internal_type?:
            | Database["public"]["Enums"]["planning_internal_type"]
            | null;
          job_id?: string | null;
          lineage_id?: string;
          location?: string | null;
          month_day?: number | null;
          occurrence_count?: number | null;
          organization_id: string;
          previous_series_id?: string | null;
          recurrence_frequency: string;
          recurrence_interval?: number;
          segment_end_before_local?: string | null;
          segment_start_local: string;
          starts_at_local: string;
          time_kind: Database["public"]["Enums"]["planning_time_kind"];
          timezone?: string;
          title?: string | null;
          until_local_date?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          weekdays?: number[] | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          creation_request_id?: string | null;
          description?: string | null;
          duration_days?: number | null;
          duration_minutes?: number | null;
          entry_kind?: Database["public"]["Enums"]["planning_entry_kind"];
          generated_through_local?: string | null;
          id?: string;
          internal_type?:
            | Database["public"]["Enums"]["planning_internal_type"]
            | null;
          job_id?: string | null;
          lineage_id?: string;
          location?: string | null;
          month_day?: number | null;
          occurrence_count?: number | null;
          organization_id?: string;
          previous_series_id?: string | null;
          recurrence_frequency?: string;
          recurrence_interval?: number;
          segment_end_before_local?: string | null;
          segment_start_local?: string;
          starts_at_local?: string;
          time_kind?: Database["public"]["Enums"]["planning_time_kind"];
          timezone?: string;
          title?: string | null;
          until_local_date?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          weekdays?: number[] | null;
        };
        Relationships: [
          {
            foreignKeyName: "planning_series_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_series_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planning_series_previous_series_id_fkey";
            columns: ["previous_series_id"];
            isOneToOne: false;
            referencedRelation: "planning_series";
            referencedColumns: ["id"];
          },
        ];
      };
      problem_report_events: {
        Row: {
          actor_id: string | null;
          created_at: string;
          event_type: string;
          id: string;
          organization_id: string;
          payload: Json;
          report_id: string;
        };
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          event_type: string;
          id?: string;
          organization_id: string;
          payload?: Json;
          report_id: string;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          event_type?: string;
          id?: string;
          organization_id?: string;
          payload?: Json;
          report_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "problem_report_events_report_id_organization_id_fkey";
            columns: ["report_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "problem_reports";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      problem_report_files: {
        Row: {
          created_at: string;
          file_name: string;
          id: string;
          kind: string;
          mime_type: string;
          organization_id: string;
          report_id: string;
          size_bytes: number;
          storage_path: string;
        };
        Insert: {
          created_at?: string;
          file_name: string;
          id: string;
          kind: string;
          mime_type: string;
          organization_id: string;
          report_id: string;
          size_bytes: number;
          storage_path: string;
        };
        Update: {
          created_at?: string;
          file_name?: string;
          id?: string;
          kind?: string;
          mime_type?: string;
          organization_id?: string;
          report_id?: string;
          size_bytes?: number;
          storage_path?: string;
        };
        Relationships: [
          {
            foreignKeyName: "problem_report_files_report_id_organization_id_fkey";
            columns: ["report_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "problem_reports";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      problem_report_signals: {
        Row: {
          id: string;
          organization_id: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "problem_report_signals_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "problem_report_signals_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      problem_reports: {
        Row: {
          assignee_id: string | null;
          bucket: string | null;
          closed_at: string | null;
          context: Json | null;
          created_at: string;
          description: string | null;
          filed_by_id: string | null;
          handed_out_at: string | null;
          id: string;
          number: number;
          organization_id: string;
          originals_deleted_at: string | null;
          reporter_id: string;
          response: string | null;
          response_by_agent: boolean;
          scrub_revision: number;
          scrub_state: string;
          scrub_version: number | null;
          scrubbed_context: Json | null;
          scrubbed_description: string | null;
          status: string;
        };
        Insert: {
          assignee_id?: string | null;
          bucket?: string | null;
          closed_at?: string | null;
          context?: Json | null;
          created_at?: string;
          description?: string | null;
          filed_by_id?: string | null;
          handed_out_at?: string | null;
          id?: string;
          number?: number;
          organization_id: string;
          originals_deleted_at?: string | null;
          reporter_id: string;
          response?: string | null;
          response_by_agent?: boolean;
          scrub_revision?: number;
          scrub_state?: string;
          scrub_version?: number | null;
          scrubbed_context?: Json | null;
          scrubbed_description?: string | null;
          status?: string;
        };
        Update: {
          assignee_id?: string | null;
          bucket?: string | null;
          closed_at?: string | null;
          context?: Json | null;
          created_at?: string;
          description?: string | null;
          filed_by_id?: string | null;
          handed_out_at?: string | null;
          id?: string;
          number?: number;
          organization_id?: string;
          originals_deleted_at?: string | null;
          reporter_id?: string;
          response?: string | null;
          response_by_agent?: boolean;
          scrub_revision?: number;
          scrub_state?: string;
          scrub_version?: number | null;
          scrubbed_context?: Json | null;
          scrubbed_description?: string | null;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "problem_reports_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "problem_reports_filed_by_id_fkey";
            columns: ["filed_by_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "problem_reports_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "problem_reports_reporter_id_fkey";
            columns: ["reporter_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          avatar_path: string | null;
          created_at: string;
          email: string | null;
          first_name: string | null;
          id: string;
          last_name: string | null;
          updated_at: string | null;
        };
        Insert: {
          avatar_path?: string | null;
          created_at?: string;
          email?: string | null;
          first_name?: string | null;
          id: string;
          last_name?: string | null;
          updated_at?: string | null;
        };
        Update: {
          avatar_path?: string | null;
          created_at?: string;
          email?: string | null;
          first_name?: string | null;
          id?: string;
          last_name?: string | null;
          updated_at?: string | null;
        };
        Relationships: [];
      };
      projects: {
        Row: {
          client_id: string | null;
          contact_id: string | null;
          created_at: string;
          created_by: string;
          description: string | null;
          execution_override_reason: string | null;
          execution_state_override:
            | Database["public"]["Enums"]["work_execution_state"]
            | null;
          execution_version: number;
          id: string;
          name: string;
          organization_id: string;
          planned_end_date: string | null;
          planned_start_date: string | null;
          project_number: string | null;
          site_id: string | null;
          status_override: Database["public"]["Enums"]["project_status"] | null;
          updated_at: string;
        };
        Insert: {
          client_id?: string | null;
          contact_id?: string | null;
          created_at?: string;
          created_by: string;
          description?: string | null;
          execution_override_reason?: string | null;
          execution_state_override?:
            | Database["public"]["Enums"]["work_execution_state"]
            | null;
          execution_version?: number;
          id?: string;
          name: string;
          organization_id: string;
          planned_end_date?: string | null;
          planned_start_date?: string | null;
          project_number?: string | null;
          site_id?: string | null;
          status_override?:
            | Database["public"]["Enums"]["project_status"]
            | null;
          updated_at?: string;
        };
        Update: {
          client_id?: string | null;
          contact_id?: string | null;
          created_at?: string;
          created_by?: string;
          description?: string | null;
          execution_override_reason?: string | null;
          execution_state_override?:
            | Database["public"]["Enums"]["work_execution_state"]
            | null;
          execution_version?: number;
          id?: string;
          name?: string;
          organization_id?: string;
          planned_end_date?: string | null;
          planned_start_date?: string | null;
          project_number?: string | null;
          site_id?: string | null;
          status_override?:
            | Database["public"]["Enums"]["project_status"]
            | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "projects_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "projects_contact_id_fkey";
            columns: ["contact_id"];
            isOneToOne: false;
            referencedRelation: "client_contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "projects_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "projects_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "projects_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "client_sites";
            referencedColumns: ["id"];
          },
        ];
      };
      qualification_events: {
        Row: {
          capability_id: string | null;
          created_at: string;
          created_by: string | null;
          event_payload: Json;
          event_type: string;
          id: string;
          organization_id: string;
        };
        Insert: {
          capability_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          event_payload?: Json;
          event_type: string;
          id?: string;
          organization_id: string;
        };
        Update: {
          capability_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          event_payload?: Json;
          event_type?: string;
          id?: string;
          organization_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "qualification_events_capability_id_fkey";
            columns: ["capability_id"];
            isOneToOne: false;
            referencedRelation: "organization_capabilities";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qualification_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      rate_limit_attempts: {
        Row: {
          action: string;
          attempted_at: string;
          expires_at: string;
          id: number;
          subject_hash: string;
        };
        Insert: {
          action: string;
          attempted_at?: string;
          expires_at: string;
          id?: never;
          subject_hash: string;
        };
        Update: {
          action?: string;
          attempted_at?: string;
          expires_at?: string;
          id?: never;
          subject_hash?: string;
        };
        Relationships: [];
      };
      realtime_deletions: {
        Row: {
          created_at: string;
          id: string;
          organization_id: string;
          row_id: string;
          table_name: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          organization_id: string;
          row_id: string;
          table_name: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          organization_id?: string;
          row_id?: string;
          table_name?: string;
        };
        Relationships: [
          {
            foreignKeyName: "realtime_deletions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      resend_webhook_events: {
        Row: {
          event_type: string;
          ledger: string | null;
          occurred_at: string;
          provider_message_id: string | null;
          received_at: string;
          svix_id: string;
        };
        Insert: {
          event_type: string;
          ledger?: string | null;
          occurred_at: string;
          provider_message_id?: string | null;
          received_at?: string;
          svix_id: string;
        };
        Update: {
          event_type?: string;
          ledger?: string | null;
          occurred_at?: string;
          provider_message_id?: string | null;
          received_at?: string;
          svix_id?: string;
        };
        Relationships: [];
      };
      school_days: {
        Row: {
          cancelled_at: string | null;
          cancelled_by: string | null;
          created_at: string;
          created_by: string;
          employee_record_id: string;
          end_date: string | null;
          ended_at: string | null;
          ended_by: string | null;
          id: string;
          kind: string;
          organization_id: string;
          start_date: string;
          weekday: number | null;
        };
        Insert: {
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          created_by: string;
          employee_record_id: string;
          end_date?: string | null;
          ended_at?: string | null;
          ended_by?: string | null;
          id?: string;
          kind: string;
          organization_id: string;
          start_date: string;
          weekday?: number | null;
        };
        Update: {
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          created_by?: string;
          employee_record_id?: string;
          end_date?: string | null;
          ended_at?: string | null;
          ended_by?: string | null;
          id?: string;
          kind?: string;
          organization_id?: string;
          start_date?: string;
          weekday?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "school_days_employee_record_id_fkey";
            columns: ["employee_record_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "school_days_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      service_case_equipment_links: {
        Row: {
          created_at: string;
          created_by: string;
          equipment_id: string;
          id: string;
          organization_id: string;
          service_case_id: string;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          equipment_id: string;
          id?: string;
          organization_id: string;
          service_case_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          equipment_id?: string;
          id?: string;
          organization_id?: string;
          service_case_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "service_case_equipment_links_equipment_id_organization_id_fkey";
            columns: ["equipment_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "installed_equipment";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "service_case_equipment_links_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_case_equipment_links_service_case_id_organization__fkey";
            columns: ["service_case_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "service_cases";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      service_case_events: {
        Row: {
          actor_id: string;
          after_snapshot: Json;
          before_snapshot: Json | null;
          event_type: Database["public"]["Enums"]["service_case_event_type"];
          id: string;
          idempotency_key: string;
          organization_id: string;
          reason: string | null;
          recorded_at: string;
          request_operation: string;
          request_payload: Json;
          service_case_id: string;
        };
        Insert: {
          actor_id: string;
          after_snapshot: Json;
          before_snapshot?: Json | null;
          event_type: Database["public"]["Enums"]["service_case_event_type"];
          id?: string;
          idempotency_key: string;
          organization_id: string;
          reason?: string | null;
          recorded_at?: string;
          request_operation: string;
          request_payload: Json;
          service_case_id: string;
        };
        Update: {
          actor_id?: string;
          after_snapshot?: Json;
          before_snapshot?: Json | null;
          event_type?: Database["public"]["Enums"]["service_case_event_type"];
          id?: string;
          idempotency_key?: string;
          organization_id?: string;
          reason?: string | null;
          recorded_at?: string;
          request_operation?: string;
          request_payload?: Json;
          service_case_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "service_case_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_case_events_service_case_id_organization_id_fkey";
            columns: ["service_case_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "service_cases";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      service_case_evidence_links: {
        Row: {
          created_at: string;
          created_by: string;
          id: string;
          organization_id: string;
          service_case_id: string;
          work_artifact_revision_id: string;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          id?: string;
          organization_id: string;
          service_case_id: string;
          work_artifact_revision_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          id?: string;
          organization_id?: string;
          service_case_id?: string;
          work_artifact_revision_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "service_case_evidence_links_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_case_evidence_links_service_case_id_organization_i_fkey";
            columns: ["service_case_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "service_cases";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "service_case_evidence_links_work_artifact_revision_id_orga_fkey";
            columns: ["work_artifact_revision_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_artifact_revisions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      service_case_relations: {
        Row: {
          created_at: string;
          created_by: string;
          id: string;
          organization_id: string;
          reason: string;
          related_service_case_id: string;
          relation_type: Database["public"]["Enums"]["service_case_relation_type"];
          service_case_id: string;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          id?: string;
          organization_id: string;
          reason: string;
          related_service_case_id: string;
          relation_type: Database["public"]["Enums"]["service_case_relation_type"];
          service_case_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          id?: string;
          organization_id?: string;
          reason?: string;
          related_service_case_id?: string;
          relation_type?: Database["public"]["Enums"]["service_case_relation_type"];
          service_case_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "service_case_relations_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_case_relations_related_service_case_id_organizatio_fkey";
            columns: ["related_service_case_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "service_cases";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "service_case_relations_service_case_id_organization_id_fkey";
            columns: ["service_case_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "service_cases";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      service_cases: {
        Row: {
          access_instructions: string | null;
          case_number: string;
          charge_context: Database["public"]["Enums"]["service_case_charge_context"];
          client_id: string;
          contact_id: string | null;
          created_at: string;
          created_by: string;
          id: string;
          intake_type: Database["public"]["Enums"]["service_case_intake_type"];
          job_id: string | null;
          organization_id: string;
          original_details: string | null;
          original_statement: string;
          resolution_note: string | null;
          site_id: string;
          source_request_id: string | null;
          status: Database["public"]["Enums"]["service_case_status"];
          summary: string;
          triage_note: string | null;
          updated_at: string;
          updated_by: string;
          urgency: Database["public"]["Enums"]["request_urgency"];
          version: number;
        };
        Insert: {
          access_instructions?: string | null;
          case_number: string;
          charge_context?: Database["public"]["Enums"]["service_case_charge_context"];
          client_id: string;
          contact_id?: string | null;
          created_at?: string;
          created_by: string;
          id: string;
          intake_type: Database["public"]["Enums"]["service_case_intake_type"];
          job_id?: string | null;
          organization_id: string;
          original_details?: string | null;
          original_statement: string;
          resolution_note?: string | null;
          site_id: string;
          source_request_id?: string | null;
          status?: Database["public"]["Enums"]["service_case_status"];
          summary: string;
          triage_note?: string | null;
          updated_at?: string;
          updated_by: string;
          urgency?: Database["public"]["Enums"]["request_urgency"];
          version?: number;
        };
        Update: {
          access_instructions?: string | null;
          case_number?: string;
          charge_context?: Database["public"]["Enums"]["service_case_charge_context"];
          client_id?: string;
          contact_id?: string | null;
          created_at?: string;
          created_by?: string;
          id?: string;
          intake_type?: Database["public"]["Enums"]["service_case_intake_type"];
          job_id?: string | null;
          organization_id?: string;
          original_details?: string | null;
          original_statement?: string;
          resolution_note?: string | null;
          site_id?: string;
          source_request_id?: string | null;
          status?: Database["public"]["Enums"]["service_case_status"];
          summary?: string;
          triage_note?: string | null;
          updated_at?: string;
          updated_by?: string;
          urgency?: Database["public"]["Enums"]["request_urgency"];
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "service_cases_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_cases_contact_id_fkey";
            columns: ["contact_id"];
            isOneToOne: false;
            referencedRelation: "client_contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_cases_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_cases_job_id_organization_id_fkey";
            columns: ["job_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "service_cases_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_cases_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "client_sites";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_cases_source_request_id_fkey";
            columns: ["source_request_id"];
            isOneToOne: false;
            referencedRelation: "client_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      sickness_report_events: {
        Row: {
          created_at: string;
          created_by: string | null;
          employee_record_id: string;
          event_payload: Json;
          event_type: string;
          id: string;
          organization_id: string;
          sickness_report_id: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          employee_record_id: string;
          event_payload?: Json;
          event_type: string;
          id?: string;
          organization_id: string;
          sickness_report_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          employee_record_id?: string;
          event_payload?: Json;
          event_type?: string;
          id?: string;
          organization_id?: string;
          sickness_report_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "sickness_report_events_employee_record_id_fkey";
            columns: ["employee_record_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sickness_report_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sickness_report_events_sickness_report_id_fkey";
            columns: ["sickness_report_id"];
            isOneToOne: false;
            referencedRelation: "sickness_reports";
            referencedColumns: ["id"];
          },
        ];
      };
      sickness_reports: {
        Row: {
          absence_type: string;
          cancellation_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          created_at: string;
          day_portion: string;
          employee_record_id: string;
          end_date: string | null;
          evidence_required: boolean;
          evidence_status: string;
          id: string;
          organization_id: string;
          reported_by: string | null;
          start_date: string;
          status: string;
          updated_at: string;
        };
        Insert: {
          absence_type?: string;
          cancellation_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          day_portion?: string;
          employee_record_id: string;
          end_date?: string | null;
          evidence_required?: boolean;
          evidence_status?: string;
          id?: string;
          organization_id: string;
          reported_by?: string | null;
          start_date: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          absence_type?: string;
          cancellation_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          day_portion?: string;
          employee_record_id?: string;
          end_date?: string | null;
          evidence_required?: boolean;
          evidence_status?: string;
          id?: string;
          organization_id?: string;
          reported_by?: string | null;
          start_date?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "sickness_reports_employee_record_id_fkey";
            columns: ["employee_record_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sickness_reports_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      site_access_proposals: {
        Row: {
          access_notes: string | null;
          applied_access_notes: boolean;
          applied_contact_id: string | null;
          client_id: string;
          contact_name: string | null;
          contact_note: string | null;
          contact_phone: string | null;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          id: string;
          job_id: string;
          organization_id: string;
          proposed_at: string;
          proposed_by: string | null;
          rejection_reason: string | null;
          revision: number;
          site_id: string;
          status: string;
          updated_at: string;
        };
        Insert: {
          access_notes?: string | null;
          applied_access_notes?: boolean;
          applied_contact_id?: string | null;
          client_id: string;
          contact_name?: string | null;
          contact_note?: string | null;
          contact_phone?: string | null;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          id?: string;
          job_id: string;
          organization_id: string;
          proposed_at?: string;
          proposed_by?: string | null;
          rejection_reason?: string | null;
          revision?: number;
          site_id: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          access_notes?: string | null;
          applied_access_notes?: boolean;
          applied_contact_id?: string | null;
          client_id?: string;
          contact_name?: string | null;
          contact_note?: string | null;
          contact_phone?: string | null;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          id?: string;
          job_id?: string;
          organization_id?: string;
          proposed_at?: string;
          proposed_by?: string | null;
          rejection_reason?: string | null;
          revision?: number;
          site_id?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "site_access_proposals_applied_contact_id_fkey";
            columns: ["applied_contact_id"];
            isOneToOne: false;
            referencedRelation: "client_contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "site_access_proposals_job_fk";
            columns: ["job_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "site_access_proposals_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "site_access_proposals_site_fk";
            columns: ["site_id", "client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "client_sites";
            referencedColumns: ["id", "client_id", "organization_id"];
          },
        ];
      };
      standby_allowance_rules: {
        Row: {
          amount_cents: number | null;
          effective_from: string;
          id: string;
          organization_id: string;
          previous_amount_cents: number | null;
          previous_unit: string | null;
          recorded_at: string;
          recorded_by: string | null;
          unit: string | null;
        };
        Insert: {
          amount_cents?: number | null;
          effective_from: string;
          id?: string;
          organization_id: string;
          previous_amount_cents?: number | null;
          previous_unit?: string | null;
          recorded_at?: string;
          recorded_by?: string | null;
          unit?: string | null;
        };
        Update: {
          amount_cents?: number | null;
          effective_from?: string;
          id?: string;
          organization_id?: string;
          previous_amount_cents?: number | null;
          previous_unit?: string | null;
          recorded_at?: string;
          recorded_by?: string | null;
          unit?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "standby_allowance_rules_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      standby_working_time_rules: {
        Row: {
          carried_over: boolean;
          counts_as_working_time: boolean;
          effective_from: string;
          id: string;
          organization_id: string;
          previous_counts_as_working_time: boolean | null;
          recorded_at: string;
          recorded_by: string | null;
        };
        Insert: {
          carried_over?: boolean;
          counts_as_working_time: boolean;
          effective_from: string;
          id?: string;
          organization_id: string;
          previous_counts_as_working_time?: boolean | null;
          recorded_at?: string;
          recorded_by?: string | null;
        };
        Update: {
          carried_over?: boolean;
          counts_as_working_time?: boolean;
          effective_from?: string;
          id?: string;
          organization_id?: string;
          previous_counts_as_working_time?: boolean | null;
          recorded_at?: string;
          recorded_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "standby_working_time_rules_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      storage_purge_queue: {
        Row: {
          attempts: number;
          id: string;
          last_attempt_at: string | null;
          organization_id: string;
          purge_after: string;
          queued_at: string;
          storage_path: string;
          writes_end_at: string | null;
        };
        Insert: {
          attempts?: number;
          id?: string;
          last_attempt_at?: string | null;
          organization_id: string;
          purge_after: string;
          queued_at?: string;
          storage_path: string;
          writes_end_at?: string | null;
        };
        Update: {
          attempts?: number;
          id?: string;
          last_attempt_at?: string | null;
          organization_id?: string;
          purge_after?: string;
          queued_at?: string;
          storage_path?: string;
          writes_end_at?: string | null;
        };
        Relationships: [];
      };
      subscriptions: {
        Row: {
          created_at: string;
          id: string;
          plan_id: string | null;
          status: Database["public"]["Enums"]["subscription_status"];
          updated_at: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          plan_id?: string | null;
          status?: Database["public"]["Enums"]["subscription_status"];
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          plan_id?: string | null;
          status?: Database["public"]["Enums"]["subscription_status"];
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      team_events: {
        Row: {
          created_at: string;
          created_by: string | null;
          event_payload: Json;
          event_type: string;
          id: string;
          organization_id: string;
          team_id: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          event_payload?: Json;
          event_type: string;
          id?: string;
          organization_id: string;
          team_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          event_payload?: Json;
          event_type?: string;
          id?: string;
          organization_id?: string;
          team_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "team_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "team_events_team_id_fkey";
            columns: ["team_id"];
            isOneToOne: false;
            referencedRelation: "teams";
            referencedColumns: ["id"];
          },
        ];
      };
      team_memberships: {
        Row: {
          created_at: string;
          created_by: string | null;
          employee_record_id: string;
          ended_by: string | null;
          id: string;
          organization_id: string;
          team_id: string;
          updated_at: string;
          valid_from: string;
          valid_until: string | null;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          employee_record_id: string;
          ended_by?: string | null;
          id?: string;
          organization_id: string;
          team_id: string;
          updated_at?: string;
          valid_from: string;
          valid_until?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          employee_record_id?: string;
          ended_by?: string | null;
          id?: string;
          organization_id?: string;
          team_id?: string;
          updated_at?: string;
          valid_from?: string;
          valid_until?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "team_memberships_employee_record_id_fkey";
            columns: ["employee_record_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "team_memberships_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "team_memberships_team_id_fkey";
            columns: ["team_id"];
            isOneToOne: false;
            referencedRelation: "teams";
            referencedColumns: ["id"];
          },
        ];
      };
      teams: {
        Row: {
          created_at: string;
          created_by: string | null;
          description: string | null;
          dissolved_at: string | null;
          id: string;
          name: string;
          organization_id: string;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          dissolved_at?: string | null;
          id?: string;
          name: string;
          organization_id: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          dissolved_at?: string | null;
          id?: string;
          name?: string;
          organization_id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "teams_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      time_account_adjustment_events: {
        Row: {
          actor_id: string;
          event_type: string;
          id: string;
          occurred_at: string;
          operation_id: string;
          organization_id: string;
          reason: string | null;
          request_id: string;
          responsibility_snapshot: Json | null;
        };
        Insert: {
          actor_id: string;
          event_type: string;
          id?: string;
          occurred_at?: string;
          operation_id: string;
          organization_id: string;
          reason?: string | null;
          request_id: string;
          responsibility_snapshot?: Json | null;
        };
        Update: {
          actor_id?: string;
          event_type?: string;
          id?: string;
          occurred_at?: string;
          operation_id?: string;
          organization_id?: string;
          reason?: string | null;
          request_id?: string;
          responsibility_snapshot?: Json | null;
        };
        Relationships: [
          {
            foreignKeyName: "time_account_adjustment_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_account_adjustment_events_request_org_fkey";
            columns: ["request_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_account_adjustment_requests";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      time_account_adjustment_requests: {
        Row: {
          account_id: string;
          adjustment_kind: Database["public"]["Enums"]["time_account_adjustment_kind"];
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_reason: string | null;
          effective_date: string;
          employee_record_id: string;
          id: string;
          minutes: number;
          operation_id: string;
          organization_id: string;
          reason: string;
          request_hash: string;
          requested_by: string;
          status: Database["public"]["Enums"]["time_account_request_status"];
          updated_at: string;
          version: number;
        };
        Insert: {
          account_id: string;
          adjustment_kind: Database["public"]["Enums"]["time_account_adjustment_kind"];
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_reason?: string | null;
          effective_date: string;
          employee_record_id: string;
          id?: string;
          minutes: number;
          operation_id: string;
          organization_id: string;
          reason: string;
          request_hash: string;
          requested_by: string;
          status?: Database["public"]["Enums"]["time_account_request_status"];
          updated_at?: string;
          version?: number;
        };
        Update: {
          account_id?: string;
          adjustment_kind?: Database["public"]["Enums"]["time_account_adjustment_kind"];
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_reason?: string | null;
          effective_date?: string;
          employee_record_id?: string;
          id?: string;
          minutes?: number;
          operation_id?: string;
          organization_id?: string;
          reason?: string;
          request_hash?: string;
          requested_by?: string;
          status?: Database["public"]["Enums"]["time_account_request_status"];
          updated_at?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "time_account_adjustment_requests_account_org_fkey";
            columns: ["account_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_accounts";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_account_adjustment_requests_employee_org_fkey";
            columns: ["employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_account_adjustment_requests_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      time_account_events: {
        Row: {
          account_id: string;
          adjustment_request_id: string | null;
          close_version_id: string | null;
          created_at: string;
          created_by: string;
          effective_date: string;
          employee_record_id: string;
          event_kind: Database["public"]["Enums"]["time_account_event_kind"];
          id: string;
          minutes: number;
          operation_id: string;
          organization_id: string;
          reason: string;
          request_hash: string;
          reverses_event_id: string | null;
        };
        Insert: {
          account_id: string;
          adjustment_request_id?: string | null;
          close_version_id?: string | null;
          created_at?: string;
          created_by: string;
          effective_date: string;
          employee_record_id: string;
          event_kind: Database["public"]["Enums"]["time_account_event_kind"];
          id?: string;
          minutes: number;
          operation_id: string;
          organization_id: string;
          reason: string;
          request_hash: string;
          reverses_event_id?: string | null;
        };
        Update: {
          account_id?: string;
          adjustment_request_id?: string | null;
          close_version_id?: string | null;
          created_at?: string;
          created_by?: string;
          effective_date?: string;
          employee_record_id?: string;
          event_kind?: Database["public"]["Enums"]["time_account_event_kind"];
          id?: string;
          minutes?: number;
          operation_id?: string;
          organization_id?: string;
          reason?: string;
          request_hash?: string;
          reverses_event_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "time_account_events_account_org_fkey";
            columns: ["account_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_accounts";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_account_events_close_org_fkey";
            columns: ["close_version_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_period_close_versions";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_account_events_employee_org_fkey";
            columns: ["employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_account_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_account_events_request_org_fkey";
            columns: ["adjustment_request_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_account_adjustment_requests";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_account_events_reverses_org_fkey";
            columns: ["reverses_event_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_account_events";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      time_account_opening_corrections: {
        Row: {
          account_id: string;
          corrected_opened_on: string;
          created_at: string;
          created_by: string;
          id: string;
          opening_event_id: string;
          operation_id: string;
          organization_id: string;
          previous_opened_on: string;
          reason: string;
          request_hash: string;
          reversal_event_id: string;
          reversed_event_id: string;
        };
        Insert: {
          account_id: string;
          corrected_opened_on: string;
          created_at?: string;
          created_by: string;
          id?: string;
          opening_event_id: string;
          operation_id: string;
          organization_id: string;
          previous_opened_on: string;
          reason: string;
          request_hash: string;
          reversal_event_id: string;
          reversed_event_id: string;
        };
        Update: {
          account_id?: string;
          corrected_opened_on?: string;
          created_at?: string;
          created_by?: string;
          id?: string;
          opening_event_id?: string;
          operation_id?: string;
          organization_id?: string;
          previous_opened_on?: string;
          reason?: string;
          request_hash?: string;
          reversal_event_id?: string;
          reversed_event_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "time_account_opening_corrections_account_org_fkey";
            columns: ["account_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_accounts";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_account_opening_corrections_opening_org_fkey";
            columns: ["opening_event_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_account_events";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_account_opening_corrections_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_account_opening_corrections_reversal_org_fkey";
            columns: ["reversal_event_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_account_events";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_account_opening_corrections_reversed_org_fkey";
            columns: ["reversed_event_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_account_events";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      time_account_policies: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          is_default: boolean;
          name: string;
          organization_id: string;
          retired_at: string | null;
          updated_at: string;
          version: number;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_default?: boolean;
          name: string;
          organization_id: string;
          retired_at?: string | null;
          updated_at?: string;
          version?: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_default?: boolean;
          name?: string;
          organization_id?: string;
          retired_at?: string | null;
          updated_at?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "time_account_policies_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      time_account_policy_assignments: {
        Row: {
          assigned_by: string;
          created_at: string;
          employee_record_id: string;
          id: string;
          operation_id: string;
          organization_id: string;
          policy_id: string;
          reason: string;
          request_hash: string;
          valid_from: string;
          valid_until: string | null;
        };
        Insert: {
          assigned_by: string;
          created_at?: string;
          employee_record_id: string;
          id?: string;
          operation_id: string;
          organization_id: string;
          policy_id: string;
          reason: string;
          request_hash: string;
          valid_from: string;
          valid_until?: string | null;
        };
        Update: {
          assigned_by?: string;
          created_at?: string;
          employee_record_id?: string;
          id?: string;
          operation_id?: string;
          organization_id?: string;
          policy_id?: string;
          reason?: string;
          request_hash?: string;
          valid_from?: string;
          valid_until?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "time_account_policy_assignments_employee_org_fkey";
            columns: ["employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_account_policy_assignments_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_account_policy_assignments_policy_org_fkey";
            columns: ["policy_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_account_policies";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      time_account_policy_credit_rules: {
        Row: {
          activity_kind: Database["public"]["Enums"]["time_segment_kind"];
          created_at: string;
          credit_percentage: number;
          id: string;
          organization_id: string;
          policy_version_id: string;
          standby_context:
            | Database["public"]["Enums"]["time_standby_context"]
            | null;
          travel_role: Database["public"]["Enums"]["time_travel_role"] | null;
          travel_route: Database["public"]["Enums"]["time_travel_route"] | null;
        };
        Insert: {
          activity_kind: Database["public"]["Enums"]["time_segment_kind"];
          created_at?: string;
          credit_percentage: number;
          id?: string;
          organization_id: string;
          policy_version_id: string;
          standby_context?:
            | Database["public"]["Enums"]["time_standby_context"]
            | null;
          travel_role?: Database["public"]["Enums"]["time_travel_role"] | null;
          travel_route?:
            | Database["public"]["Enums"]["time_travel_route"]
            | null;
        };
        Update: {
          activity_kind?: Database["public"]["Enums"]["time_segment_kind"];
          created_at?: string;
          credit_percentage?: number;
          id?: string;
          organization_id?: string;
          policy_version_id?: string;
          standby_context?:
            | Database["public"]["Enums"]["time_standby_context"]
            | null;
          travel_role?: Database["public"]["Enums"]["time_travel_role"] | null;
          travel_route?:
            | Database["public"]["Enums"]["time_travel_route"]
            | null;
        };
        Relationships: [
          {
            foreignKeyName: "time_account_policy_credit_rules_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_account_policy_credit_rules_version_org_fkey";
            columns: ["policy_version_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_account_policy_versions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      time_account_policy_supplement_rules: {
        Row: {
          activity_kind: Database["public"]["Enums"]["time_segment_kind"];
          created_at: string;
          enabled: boolean;
          id: string;
          organization_id: string;
          policy_version_id: string;
          supplement_kind: Database["public"]["Enums"]["time_supplement_kind"];
        };
        Insert: {
          activity_kind: Database["public"]["Enums"]["time_segment_kind"];
          created_at?: string;
          enabled?: boolean;
          id?: string;
          organization_id: string;
          policy_version_id: string;
          supplement_kind: Database["public"]["Enums"]["time_supplement_kind"];
        };
        Update: {
          activity_kind?: Database["public"]["Enums"]["time_segment_kind"];
          created_at?: string;
          enabled?: boolean;
          id?: string;
          organization_id?: string;
          policy_version_id?: string;
          supplement_kind?: Database["public"]["Enums"]["time_supplement_kind"];
        };
        Relationships: [
          {
            foreignKeyName: "time_account_policy_supplement_rules_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_account_policy_supplement_rules_version_org_fkey";
            columns: ["policy_version_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_account_policy_versions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      time_account_policy_versions: {
        Row: {
          calculation_schema_version: number;
          confirmed_at: string;
          confirmed_by: string;
          created_at: string;
          effective_from: string;
          id: string;
          night_window_end: string | null;
          night_window_start: string | null;
          operation_id: string;
          organization_id: string;
          policy_id: string;
          request_hash: string;
          sickness_treatment: Database["public"]["Enums"]["time_absence_treatment"];
          vacation_treatment: Database["public"]["Enums"]["time_absence_treatment"];
          version: number;
        };
        Insert: {
          calculation_schema_version?: number;
          confirmed_at?: string;
          confirmed_by: string;
          created_at?: string;
          effective_from: string;
          id?: string;
          night_window_end?: string | null;
          night_window_start?: string | null;
          operation_id: string;
          organization_id: string;
          policy_id: string;
          request_hash: string;
          sickness_treatment: Database["public"]["Enums"]["time_absence_treatment"];
          vacation_treatment: Database["public"]["Enums"]["time_absence_treatment"];
          version: number;
        };
        Update: {
          calculation_schema_version?: number;
          confirmed_at?: string;
          confirmed_by?: string;
          created_at?: string;
          effective_from?: string;
          id?: string;
          night_window_end?: string | null;
          night_window_start?: string | null;
          operation_id?: string;
          organization_id?: string;
          policy_id?: string;
          request_hash?: string;
          sickness_treatment?: Database["public"]["Enums"]["time_absence_treatment"];
          vacation_treatment?: Database["public"]["Enums"]["time_absence_treatment"];
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "time_account_policy_versions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_account_policy_versions_policy_org_fkey";
            columns: ["policy_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_account_policies";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      time_account_policy_warning_rules: {
        Row: {
          created_at: string;
          enabled: boolean;
          id: string;
          organization_id: string;
          policy_version_id: string;
          severity: Database["public"]["Enums"]["time_finding_severity"];
          threshold_minutes: number | null;
          warning_kind: Database["public"]["Enums"]["time_policy_warning_kind"];
        };
        Insert: {
          created_at?: string;
          enabled?: boolean;
          id?: string;
          organization_id: string;
          policy_version_id: string;
          severity?: Database["public"]["Enums"]["time_finding_severity"];
          threshold_minutes?: number | null;
          warning_kind: Database["public"]["Enums"]["time_policy_warning_kind"];
        };
        Update: {
          created_at?: string;
          enabled?: boolean;
          id?: string;
          organization_id?: string;
          policy_version_id?: string;
          severity?: Database["public"]["Enums"]["time_finding_severity"];
          threshold_minutes?: number | null;
          warning_kind?: Database["public"]["Enums"]["time_policy_warning_kind"];
        };
        Relationships: [
          {
            foreignKeyName: "time_account_policy_warning_rules_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_account_policy_warning_rules_version_org_fkey";
            columns: ["policy_version_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_account_policy_versions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      time_accounts: {
        Row: {
          created_at: string;
          current_balance_minutes: number;
          employee_record_id: string;
          id: string;
          last_closed_period_end_date: string | null;
          opened_by: string;
          opened_on: string;
          organization_id: string;
          updated_at: string;
          version: number;
        };
        Insert: {
          created_at?: string;
          current_balance_minutes?: number;
          employee_record_id: string;
          id?: string;
          last_closed_period_end_date?: string | null;
          opened_by: string;
          opened_on: string;
          organization_id: string;
          updated_at?: string;
          version?: number;
        };
        Update: {
          created_at?: string;
          current_balance_minutes?: number;
          employee_record_id?: string;
          id?: string;
          last_closed_period_end_date?: string | null;
          opened_by?: string;
          opened_on?: string;
          organization_id?: string;
          updated_at?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "time_accounts_employee_org_fkey";
            columns: ["employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_accounts_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      time_correction_application_spans: {
        Row: {
          application_id: string;
          id: number;
          organization_id: string;
          snapshot: string;
          span: unknown;
          user_id: string | null;
        };
        Insert: {
          application_id: string;
          id?: never;
          organization_id: string;
          snapshot: string;
          span: unknown;
          user_id?: string | null;
        };
        Update: {
          application_id?: string;
          id?: never;
          organization_id?: string;
          snapshot?: string;
          span?: unknown;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "time_correction_application_spans_application_id_fkey";
            columns: ["application_id"];
            isOneToOne: false;
            referencedRelation: "time_correction_applications";
            referencedColumns: ["id"];
          },
        ];
      };
      time_correction_applications: {
        Row: {
          applied_at: string;
          applied_by: string;
          applied_snapshot: Json;
          before_snapshot: Json;
          id: string;
          operation_id: string;
          organization_id: string;
          previous_application_id: string | null;
          request_id: string;
          responsibility_snapshot: Json;
          revision: number;
          source_fingerprint: string;
        };
        Insert: {
          applied_at?: string;
          applied_by: string;
          applied_snapshot: Json;
          before_snapshot: Json;
          id?: string;
          operation_id: string;
          organization_id: string;
          previous_application_id?: string | null;
          request_id: string;
          responsibility_snapshot: Json;
          revision: number;
          source_fingerprint: string;
        };
        Update: {
          applied_at?: string;
          applied_by?: string;
          applied_snapshot?: Json;
          before_snapshot?: Json;
          id?: string;
          operation_id?: string;
          organization_id?: string;
          previous_application_id?: string | null;
          request_id?: string;
          responsibility_snapshot?: Json;
          revision?: number;
          source_fingerprint?: string;
        };
        Relationships: [
          {
            foreignKeyName: "time_correction_applications_previous_fkey";
            columns: ["previous_application_id"];
            isOneToOne: false;
            referencedRelation: "time_correction_applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_correction_applications_request_org_fkey";
            columns: ["request_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_correction_requests";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_correction_applications_revision_fkey";
            columns: ["request_id", "revision"];
            isOneToOne: false;
            referencedRelation: "time_correction_request_revisions";
            referencedColumns: ["request_id", "revision"];
          },
        ];
      };
      time_correction_events: {
        Row: {
          actor_id: string;
          comment: string | null;
          event_type: Database["public"]["Enums"]["time_correction_event_type"];
          id: string;
          occurred_at: string;
          operation_id: string;
          organization_id: string;
          request_id: string;
          responsibility_snapshot: Json | null;
          revision: number;
        };
        Insert: {
          actor_id: string;
          comment?: string | null;
          event_type: Database["public"]["Enums"]["time_correction_event_type"];
          id?: string;
          occurred_at?: string;
          operation_id: string;
          organization_id: string;
          request_id: string;
          responsibility_snapshot?: Json | null;
          revision: number;
        };
        Update: {
          actor_id?: string;
          comment?: string | null;
          event_type?: Database["public"]["Enums"]["time_correction_event_type"];
          id?: string;
          occurred_at?: string;
          operation_id?: string;
          organization_id?: string;
          request_id?: string;
          responsibility_snapshot?: Json | null;
          revision?: number;
        };
        Relationships: [
          {
            foreignKeyName: "time_correction_events_request_org_fkey";
            columns: ["request_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_correction_requests";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      time_correction_request_revisions: {
        Row: {
          before_snapshot: Json;
          created_at: string;
          created_by: string;
          organization_id: string;
          proposed_snapshot: Json;
          reason: string;
          request_id: string;
          revision: number;
          source_fingerprint: string;
        };
        Insert: {
          before_snapshot: Json;
          created_at?: string;
          created_by: string;
          organization_id: string;
          proposed_snapshot: Json;
          reason: string;
          request_id: string;
          revision: number;
          source_fingerprint: string;
        };
        Update: {
          before_snapshot?: Json;
          created_at?: string;
          created_by?: string;
          organization_id?: string;
          proposed_snapshot?: Json;
          reason?: string;
          request_id?: string;
          revision?: number;
          source_fingerprint?: string;
        };
        Relationships: [
          {
            foreignKeyName: "time_correction_revisions_request_org_fkey";
            columns: ["request_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_correction_requests";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      time_correction_request_sources: {
        Row: {
          correction_application_id: string | null;
          ordinal: number;
          organization_id: string;
          request_id: string;
          revision: number;
          source_kind: Database["public"]["Enums"]["time_correction_source_kind"];
          source_version: string;
          time_entry_id: string | null;
          time_segment_id: string | null;
          time_session_id: string | null;
        };
        Insert: {
          correction_application_id?: string | null;
          ordinal: number;
          organization_id: string;
          request_id: string;
          revision: number;
          source_kind: Database["public"]["Enums"]["time_correction_source_kind"];
          source_version: string;
          time_entry_id?: string | null;
          time_segment_id?: string | null;
          time_session_id?: string | null;
        };
        Update: {
          correction_application_id?: string | null;
          ordinal?: number;
          organization_id?: string;
          request_id?: string;
          revision?: number;
          source_kind?: Database["public"]["Enums"]["time_correction_source_kind"];
          source_version?: string;
          time_entry_id?: string | null;
          time_segment_id?: string | null;
          time_session_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "time_correction_sources_application_fkey";
            columns: ["correction_application_id"];
            isOneToOne: false;
            referencedRelation: "time_correction_applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_correction_sources_entry_org_fkey";
            columns: ["time_entry_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_entries";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_correction_sources_request_org_fkey";
            columns: ["request_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_correction_requests";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_correction_sources_revision_fkey";
            columns: ["request_id", "revision"];
            isOneToOne: false;
            referencedRelation: "time_correction_request_revisions";
            referencedColumns: ["request_id", "revision"];
          },
          {
            foreignKeyName: "time_correction_sources_segment_org_fkey";
            columns: ["time_segment_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_segments";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_correction_sources_session_org_fkey";
            columns: ["time_session_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_sessions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      time_correction_requests: {
        Row: {
          created_at: string;
          current_revision: number;
          decision_comment: string | null;
          id: string;
          kind: Database["public"]["Enums"]["time_correction_kind"];
          organization_id: string;
          requested_by: string;
          reviewed_at: string | null;
          reviewed_by: string | null;
          source_scope_key: string;
          status: Database["public"]["Enums"]["time_correction_status"];
          subject_employee_record_id: string;
          subject_user_id: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          current_revision?: number;
          decision_comment?: string | null;
          id?: string;
          kind: Database["public"]["Enums"]["time_correction_kind"];
          organization_id: string;
          requested_by: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          source_scope_key: string;
          status?: Database["public"]["Enums"]["time_correction_status"];
          subject_employee_record_id: string;
          subject_user_id: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          current_revision?: number;
          decision_comment?: string | null;
          id?: string;
          kind?: Database["public"]["Enums"]["time_correction_kind"];
          organization_id?: string;
          requested_by?: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          source_scope_key?: string;
          status?: Database["public"]["Enums"]["time_correction_status"];
          subject_employee_record_id?: string;
          subject_user_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "time_correction_requests_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_correction_requests_subject_org_fkey";
            columns: ["subject_employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      time_entries: {
        Row: {
          capture_source:
            | Database["public"]["Enums"]["time_capture_source"]
            | null;
          created_at: string;
          entry_type: string;
          id: string;
          is_manual: boolean;
          job_id: string | null;
          operation_id: string | null;
          organization_id: string;
          recovery_reason: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: Database["public"]["Enums"]["time_entry_status"];
          timestamp: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          capture_source?:
            | Database["public"]["Enums"]["time_capture_source"]
            | null;
          created_at?: string;
          entry_type: string;
          id?: string;
          is_manual?: boolean;
          job_id?: string | null;
          operation_id?: string | null;
          organization_id: string;
          recovery_reason?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["time_entry_status"];
          timestamp: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          capture_source?:
            | Database["public"]["Enums"]["time_capture_source"]
            | null;
          created_at?: string;
          entry_type?: string;
          id?: string;
          is_manual?: boolean;
          job_id?: string | null;
          operation_id?: string | null;
          organization_id?: string;
          recovery_reason?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["time_entry_status"];
          timestamp?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "time_entries_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_entries_operation_fkey";
            columns: ["operation_id"];
            isOneToOne: false;
            referencedRelation: "time_operations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_entries_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      time_entry_audit_events: {
        Row: {
          action: string;
          actor_id: string;
          after_entry: Json | null;
          before_entry: Json;
          created_at: string;
          entry_id: string;
          entry_timestamp: string;
          id: string;
          organization_id: string;
        };
        Insert: {
          action: string;
          actor_id: string;
          after_entry?: Json | null;
          before_entry: Json;
          created_at?: string;
          entry_id: string;
          entry_timestamp: string;
          id?: string;
          organization_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string;
          after_entry?: Json | null;
          before_entry?: Json;
          created_at?: string;
          entry_id?: string;
          entry_timestamp?: string;
          id?: string;
          organization_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "time_entry_audit_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      time_entry_withdrawals: {
        Row: {
          actor_id: string;
          created_at: string;
          entry_id: string;
          entry_timestamp: string;
          id: string;
          organization_id: string;
          withdrawn_entry: Json;
        };
        Insert: {
          actor_id: string;
          created_at?: string;
          entry_id: string;
          entry_timestamp: string;
          id?: string;
          organization_id: string;
          withdrawn_entry: Json;
        };
        Update: {
          actor_id?: string;
          created_at?: string;
          entry_id?: string;
          entry_timestamp?: string;
          id?: string;
          organization_id?: string;
          withdrawn_entry?: Json;
        };
        Relationships: [
          {
            foreignKeyName: "time_entry_withdrawals_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      time_operations: {
        Row: {
          actor_id: string | null;
          captured_at: string | null;
          created_at: string;
          employee_record_id: string;
          expected_session_id: string | null;
          expected_version: number | null;
          id: string;
          operation_kind: Database["public"]["Enums"]["time_operation_kind"];
          organization_id: string;
          request_hash: string;
          result_payload: Json;
          resulting_segment_id: string | null;
          resulting_session_id: string | null;
          resulting_version: number | null;
          sent_at: string | null;
        };
        Insert: {
          actor_id?: string | null;
          captured_at?: string | null;
          created_at?: string;
          employee_record_id: string;
          expected_session_id?: string | null;
          expected_version?: number | null;
          id: string;
          operation_kind: Database["public"]["Enums"]["time_operation_kind"];
          organization_id: string;
          request_hash: string;
          result_payload: Json;
          resulting_segment_id?: string | null;
          resulting_session_id?: string | null;
          resulting_version?: number | null;
          sent_at?: string | null;
        };
        Update: {
          actor_id?: string | null;
          captured_at?: string | null;
          created_at?: string;
          employee_record_id?: string;
          expected_session_id?: string | null;
          expected_version?: number | null;
          id?: string;
          operation_kind?: Database["public"]["Enums"]["time_operation_kind"];
          organization_id?: string;
          request_hash?: string;
          result_payload?: Json;
          resulting_segment_id?: string | null;
          resulting_session_id?: string | null;
          resulting_version?: number | null;
          sent_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "time_operations_employee_org_fkey";
            columns: ["employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_operations_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_operations_result_segment_fkey";
            columns: ["resulting_segment_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_segments";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_operations_result_session_fkey";
            columns: ["resulting_session_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_sessions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      time_period_calculations: {
        Row: {
          absence_minutes: number;
          account_event_minutes: number;
          calculation_schema_version: number;
          credited_minutes: number;
          generated_at: string;
          generated_by: string;
          id: string;
          organization_id: string;
          overtime_minutes: number;
          period_id: string;
          source_fingerprint: string;
          source_seconds: number;
          target_minutes: number;
          version: number;
        };
        Insert: {
          absence_minutes?: number;
          account_event_minutes?: number;
          calculation_schema_version?: number;
          credited_minutes?: number;
          generated_at?: string;
          generated_by: string;
          id?: string;
          organization_id: string;
          overtime_minutes?: number;
          period_id: string;
          source_fingerprint: string;
          source_seconds?: number;
          target_minutes?: number;
          version: number;
        };
        Update: {
          absence_minutes?: number;
          account_event_minutes?: number;
          calculation_schema_version?: number;
          credited_minutes?: number;
          generated_at?: string;
          generated_by?: string;
          id?: string;
          organization_id?: string;
          overtime_minutes?: number;
          period_id?: string;
          source_fingerprint?: string;
          source_seconds?: number;
          target_minutes?: number;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "time_period_calculations_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_period_calculations_period_org_fkey";
            columns: ["period_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_periods";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      time_period_close_versions: {
        Row: {
          calculation_id: string;
          closed_at: string;
          closed_by: string;
          closing_balance_total_minutes: number;
          id: string;
          opening_balance_total_minutes: number;
          organization_id: string;
          period_delta_total_minutes: number;
          period_id: string;
          source_fingerprint: string;
          supersedes_close_version_id: string | null;
          version: number;
        };
        Insert: {
          calculation_id: string;
          closed_at?: string;
          closed_by: string;
          closing_balance_total_minutes: number;
          id?: string;
          opening_balance_total_minutes: number;
          organization_id: string;
          period_delta_total_minutes: number;
          period_id: string;
          source_fingerprint: string;
          supersedes_close_version_id?: string | null;
          version: number;
        };
        Update: {
          calculation_id?: string;
          closed_at?: string;
          closed_by?: string;
          closing_balance_total_minutes?: number;
          id?: string;
          opening_balance_total_minutes?: number;
          organization_id?: string;
          period_delta_total_minutes?: number;
          period_id?: string;
          source_fingerprint?: string;
          supersedes_close_version_id?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "time_period_close_versions_calculation_org_fkey";
            columns: ["calculation_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_period_calculations";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_period_close_versions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_period_close_versions_period_org_fkey";
            columns: ["period_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_periods";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_period_close_versions_supersedes_org_fkey";
            columns: ["supersedes_close_version_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_period_close_versions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      time_period_daily_results: {
        Row: {
          activity_kind: Database["public"]["Enums"]["time_segment_kind"];
          created_at: string;
          credit_percentage: number;
          credited_minutes: number;
          credited_seconds: number;
          employee_record_id: string;
          employee_result_id: string;
          id: string;
          local_date: string;
          night_minutes: number;
          organization_id: string;
          public_holiday_minutes: number;
          rounding_delta_seconds: number;
          sickness_minutes: number;
          source_minutes: number;
          source_seconds: number;
          standby_context:
            | Database["public"]["Enums"]["time_standby_context"]
            | null;
          sunday_minutes: number;
          target_minutes: number;
          travel_role: Database["public"]["Enums"]["time_travel_role"] | null;
          travel_route: Database["public"]["Enums"]["time_travel_route"] | null;
          vacation_minutes: number;
        };
        Insert: {
          activity_kind: Database["public"]["Enums"]["time_segment_kind"];
          created_at?: string;
          credit_percentage: number;
          credited_minutes: number;
          credited_seconds: number;
          employee_record_id: string;
          employee_result_id: string;
          id?: string;
          local_date: string;
          night_minutes?: number;
          organization_id: string;
          public_holiday_minutes?: number;
          rounding_delta_seconds: number;
          sickness_minutes?: number;
          source_minutes: number;
          source_seconds: number;
          standby_context?:
            | Database["public"]["Enums"]["time_standby_context"]
            | null;
          sunday_minutes?: number;
          target_minutes?: number;
          travel_role?: Database["public"]["Enums"]["time_travel_role"] | null;
          travel_route?:
            | Database["public"]["Enums"]["time_travel_route"]
            | null;
          vacation_minutes?: number;
        };
        Update: {
          activity_kind?: Database["public"]["Enums"]["time_segment_kind"];
          created_at?: string;
          credit_percentage?: number;
          credited_minutes?: number;
          credited_seconds?: number;
          employee_record_id?: string;
          employee_result_id?: string;
          id?: string;
          local_date?: string;
          night_minutes?: number;
          organization_id?: string;
          public_holiday_minutes?: number;
          rounding_delta_seconds?: number;
          sickness_minutes?: number;
          source_minutes?: number;
          source_seconds?: number;
          standby_context?:
            | Database["public"]["Enums"]["time_standby_context"]
            | null;
          sunday_minutes?: number;
          target_minutes?: number;
          travel_role?: Database["public"]["Enums"]["time_travel_role"] | null;
          travel_route?:
            | Database["public"]["Enums"]["time_travel_route"]
            | null;
          vacation_minutes?: number;
        };
        Relationships: [
          {
            foreignKeyName: "time_period_daily_results_employee_org_fkey";
            columns: ["employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_period_daily_results_employee_result_org_fkey";
            columns: ["employee_result_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_period_employee_results";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_period_daily_results_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      time_period_employee_results: {
        Row: {
          account_event_minutes: number;
          authoritative_targets: boolean;
          calculation_id: string;
          closing_balance_minutes: number;
          created_at: string;
          credited_minutes: number;
          employee_record_id: string;
          id: string;
          organization_id: string;
          overtime_candidate_minutes: number;
          period_delta_minutes: number;
          policy_version_id: string | null;
          previous_balance_minutes: number;
          sickness_minutes: number;
          source_minutes: number;
          source_seconds: number;
          target_minutes: number;
          vacation_minutes: number;
        };
        Insert: {
          account_event_minutes: number;
          authoritative_targets: boolean;
          calculation_id: string;
          closing_balance_minutes: number;
          created_at?: string;
          credited_minutes: number;
          employee_record_id: string;
          id?: string;
          organization_id: string;
          overtime_candidate_minutes: number;
          period_delta_minutes: number;
          policy_version_id?: string | null;
          previous_balance_minutes: number;
          sickness_minutes: number;
          source_minutes: number;
          source_seconds: number;
          target_minutes: number;
          vacation_minutes: number;
        };
        Update: {
          account_event_minutes?: number;
          authoritative_targets?: boolean;
          calculation_id?: string;
          closing_balance_minutes?: number;
          created_at?: string;
          credited_minutes?: number;
          employee_record_id?: string;
          id?: string;
          organization_id?: string;
          overtime_candidate_minutes?: number;
          period_delta_minutes?: number;
          policy_version_id?: string | null;
          previous_balance_minutes?: number;
          sickness_minutes?: number;
          source_minutes?: number;
          source_seconds?: number;
          target_minutes?: number;
          vacation_minutes?: number;
        };
        Relationships: [
          {
            foreignKeyName: "time_period_employee_results_calculation_org_fkey";
            columns: ["calculation_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_period_calculations";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_period_employee_results_employee_org_fkey";
            columns: ["employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_period_employee_results_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_period_employee_results_policy_org_fkey";
            columns: ["policy_version_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_account_policy_versions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      time_period_events: {
        Row: {
          actor_id: string;
          calculation_id: string | null;
          close_version_id: string | null;
          event_payload: Json;
          event_type: string;
          id: string;
          occurred_at: string;
          operation_id: string;
          organization_id: string;
          period_id: string;
          reason: string | null;
          request_hash: string;
        };
        Insert: {
          actor_id: string;
          calculation_id?: string | null;
          close_version_id?: string | null;
          event_payload?: Json;
          event_type: string;
          id?: string;
          occurred_at?: string;
          operation_id: string;
          organization_id: string;
          period_id: string;
          reason?: string | null;
          request_hash: string;
        };
        Update: {
          actor_id?: string;
          calculation_id?: string | null;
          close_version_id?: string | null;
          event_payload?: Json;
          event_type?: string;
          id?: string;
          occurred_at?: string;
          operation_id?: string;
          organization_id?: string;
          period_id?: string;
          reason?: string | null;
          request_hash?: string;
        };
        Relationships: [
          {
            foreignKeyName: "time_period_events_calculation_org_fkey";
            columns: ["calculation_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_period_calculations";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_period_events_close_org_fkey";
            columns: ["close_version_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_period_close_versions";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_period_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_period_events_period_org_fkey";
            columns: ["period_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_periods";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      time_period_finding_decisions: {
        Row: {
          decided_at: string;
          decided_by: string;
          decision: Database["public"]["Enums"]["time_period_finding_decision"];
          finding_id: string;
          id: string;
          operation_id: string;
          organization_id: string;
          reason: string;
          responsibility_snapshot: Json;
        };
        Insert: {
          decided_at?: string;
          decided_by: string;
          decision: Database["public"]["Enums"]["time_period_finding_decision"];
          finding_id: string;
          id?: string;
          operation_id: string;
          organization_id: string;
          reason: string;
          responsibility_snapshot: Json;
        };
        Update: {
          decided_at?: string;
          decided_by?: string;
          decision?: Database["public"]["Enums"]["time_period_finding_decision"];
          finding_id?: string;
          id?: string;
          operation_id?: string;
          organization_id?: string;
          reason?: string;
          responsibility_snapshot?: Json;
        };
        Relationships: [
          {
            foreignKeyName: "time_period_finding_decisions_finding_org_fkey";
            columns: ["finding_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_period_findings";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_period_finding_decisions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      time_period_findings: {
        Row: {
          calculation_id: string;
          created_at: string;
          employee_record_id: string | null;
          explanation: Json;
          finding_kind: Database["public"]["Enums"]["time_period_finding_kind"];
          id: string;
          local_date: string | null;
          organization_id: string;
          severity: Database["public"]["Enums"]["time_finding_severity"];
          source_fingerprint: string;
        };
        Insert: {
          calculation_id: string;
          created_at?: string;
          employee_record_id?: string | null;
          explanation?: Json;
          finding_kind: Database["public"]["Enums"]["time_period_finding_kind"];
          id?: string;
          local_date?: string | null;
          organization_id: string;
          severity: Database["public"]["Enums"]["time_finding_severity"];
          source_fingerprint: string;
        };
        Update: {
          calculation_id?: string;
          created_at?: string;
          employee_record_id?: string | null;
          explanation?: Json;
          finding_kind?: Database["public"]["Enums"]["time_period_finding_kind"];
          id?: string;
          local_date?: string | null;
          organization_id?: string;
          severity?: Database["public"]["Enums"]["time_finding_severity"];
          source_fingerprint?: string;
        };
        Relationships: [
          {
            foreignKeyName: "time_period_findings_calculation_org_fkey";
            columns: ["calculation_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_period_calculations";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_period_findings_employee_org_fkey";
            columns: ["employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_period_findings_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      time_period_result_sources: {
        Row: {
          created_at: string;
          daily_result_id: string | null;
          employee_result_id: string;
          id: string;
          organization_id: string;
          source_fingerprint: string;
          source_id: string | null;
          source_key: string | null;
          source_kind: string;
          source_snapshot: Json;
        };
        Insert: {
          created_at?: string;
          daily_result_id?: string | null;
          employee_result_id: string;
          id?: string;
          organization_id: string;
          source_fingerprint: string;
          source_id?: string | null;
          source_key?: string | null;
          source_kind: string;
          source_snapshot?: Json;
        };
        Update: {
          created_at?: string;
          daily_result_id?: string | null;
          employee_result_id?: string;
          id?: string;
          organization_id?: string;
          source_fingerprint?: string;
          source_id?: string | null;
          source_key?: string | null;
          source_kind?: string;
          source_snapshot?: Json;
        };
        Relationships: [
          {
            foreignKeyName: "time_period_result_sources_daily_result_org_fkey";
            columns: ["daily_result_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_period_daily_results";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_period_result_sources_employee_result_org_fkey";
            columns: ["employee_result_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_period_employee_results";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_period_result_sources_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      time_periods: {
        Row: {
          created_at: string;
          current_calculation_id: string | null;
          current_close_version_id: string | null;
          id: string;
          organization_id: string;
          period_end_date: string;
          period_start_date: string;
          prepared_by: string;
          state: Database["public"]["Enums"]["time_period_state"];
          timezone: string;
          updated_at: string;
          version: number;
        };
        Insert: {
          created_at?: string;
          current_calculation_id?: string | null;
          current_close_version_id?: string | null;
          id?: string;
          organization_id: string;
          period_end_date: string;
          period_start_date: string;
          prepared_by: string;
          state?: Database["public"]["Enums"]["time_period_state"];
          timezone?: string;
          updated_at?: string;
          version?: number;
        };
        Update: {
          created_at?: string;
          current_calculation_id?: string | null;
          current_close_version_id?: string | null;
          id?: string;
          organization_id?: string;
          period_end_date?: string;
          period_start_date?: string;
          prepared_by?: string;
          state?: Database["public"]["Enums"]["time_period_state"];
          timezone?: string;
          updated_at?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "time_periods_current_calculation_org_fkey";
            columns: ["current_calculation_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_period_calculations";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_periods_current_close_org_fkey";
            columns: ["current_close_version_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_period_close_versions";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_periods_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      time_segment_events: {
        Row: {
          actor_id: string | null;
          created_at: string;
          event_payload: Json;
          event_sequence: number;
          event_type: Database["public"]["Enums"]["time_segment_event_type"];
          id: string;
          occurred_at: string;
          operation_id: string;
          organization_id: string;
          segment_id: string | null;
          session_id: string | null;
          source: Database["public"]["Enums"]["time_capture_source"];
        };
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          event_payload?: Json;
          event_sequence?: never;
          event_type: Database["public"]["Enums"]["time_segment_event_type"];
          id?: string;
          occurred_at: string;
          operation_id: string;
          organization_id: string;
          segment_id?: string | null;
          session_id?: string | null;
          source: Database["public"]["Enums"]["time_capture_source"];
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          event_payload?: Json;
          event_sequence?: never;
          event_type?: Database["public"]["Enums"]["time_segment_event_type"];
          id?: string;
          occurred_at?: string;
          operation_id?: string;
          organization_id?: string;
          segment_id?: string | null;
          session_id?: string | null;
          source?: Database["public"]["Enums"]["time_capture_source"];
        };
        Relationships: [
          {
            foreignKeyName: "time_segment_events_operation_fkey";
            columns: ["operation_id"];
            isOneToOne: false;
            referencedRelation: "time_operations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_segment_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_segment_events_segment_fkey";
            columns: ["segment_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_segments";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_segment_events_session_fkey";
            columns: ["session_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_sessions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      time_segments: {
        Row: {
          allocation_kind: Database["public"]["Enums"]["time_allocation_kind"];
          created_at: string;
          employee_record_id: string;
          end_source: Database["public"]["Enums"]["time_capture_source"] | null;
          ended_at: string | null;
          ended_by: string | null;
          id: string;
          internal_type:
            | Database["public"]["Enums"]["planning_internal_type"]
            | null;
          job_id: string | null;
          kind: Database["public"]["Enums"]["time_segment_kind"];
          organization_id: string;
          session_id: string;
          standby_context:
            | Database["public"]["Enums"]["time_standby_context"]
            | null;
          start_source: Database["public"]["Enums"]["time_capture_source"];
          started_at: string;
          started_by: string | null;
          travel_role: Database["public"]["Enums"]["time_travel_role"] | null;
          travel_route: Database["public"]["Enums"]["time_travel_route"] | null;
          updated_at: string;
        };
        Insert: {
          allocation_kind: Database["public"]["Enums"]["time_allocation_kind"];
          created_at?: string;
          employee_record_id: string;
          end_source?:
            | Database["public"]["Enums"]["time_capture_source"]
            | null;
          ended_at?: string | null;
          ended_by?: string | null;
          id?: string;
          internal_type?:
            | Database["public"]["Enums"]["planning_internal_type"]
            | null;
          job_id?: string | null;
          kind: Database["public"]["Enums"]["time_segment_kind"];
          organization_id: string;
          session_id: string;
          standby_context?:
            | Database["public"]["Enums"]["time_standby_context"]
            | null;
          start_source: Database["public"]["Enums"]["time_capture_source"];
          started_at: string;
          started_by?: string | null;
          travel_role?: Database["public"]["Enums"]["time_travel_role"] | null;
          travel_route?:
            | Database["public"]["Enums"]["time_travel_route"]
            | null;
          updated_at?: string;
        };
        Update: {
          allocation_kind?: Database["public"]["Enums"]["time_allocation_kind"];
          created_at?: string;
          employee_record_id?: string;
          end_source?:
            | Database["public"]["Enums"]["time_capture_source"]
            | null;
          ended_at?: string | null;
          ended_by?: string | null;
          id?: string;
          internal_type?:
            | Database["public"]["Enums"]["planning_internal_type"]
            | null;
          job_id?: string | null;
          kind?: Database["public"]["Enums"]["time_segment_kind"];
          organization_id?: string;
          session_id?: string;
          standby_context?:
            | Database["public"]["Enums"]["time_standby_context"]
            | null;
          start_source?: Database["public"]["Enums"]["time_capture_source"];
          started_at?: string;
          started_by?: string | null;
          travel_role?: Database["public"]["Enums"]["time_travel_role"] | null;
          travel_route?:
            | Database["public"]["Enums"]["time_travel_route"]
            | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "time_segments_employee_org_fkey";
            columns: ["employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_segments_job_org_fkey";
            columns: ["job_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_segments_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_segments_session_org_fkey";
            columns: ["session_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_sessions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      time_sessions: {
        Row: {
          created_at: string;
          created_by: string | null;
          employee_record_id: string;
          ended_at: string | null;
          ended_by: string | null;
          id: string;
          organization_id: string;
          recovery_reason: string | null;
          started_at: string;
          status: Database["public"]["Enums"]["time_session_status"];
          updated_at: string;
          user_id: string;
          version: number;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          employee_record_id: string;
          ended_at?: string | null;
          ended_by?: string | null;
          id?: string;
          organization_id: string;
          recovery_reason?: string | null;
          started_at: string;
          status?: Database["public"]["Enums"]["time_session_status"];
          updated_at?: string;
          user_id: string;
          version?: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          employee_record_id?: string;
          ended_at?: string | null;
          ended_by?: string | null;
          id?: string;
          organization_id?: string;
          recovery_reason?: string | null;
          started_at?: string;
          status?: Database["public"]["Enums"]["time_session_status"];
          updated_at?: string;
          user_id?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "time_sessions_employee_org_fkey";
            columns: ["employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "time_sessions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      time_timeline_revisions: {
        Row: {
          organization_id: string;
          revision: number;
        };
        Insert: {
          organization_id: string;
          revision?: number;
        };
        Update: {
          organization_id?: string;
          revision?: number;
        };
        Relationships: [
          {
            foreignKeyName: "time_timeline_revisions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      vacation_request_events: {
        Row: {
          created_at: string;
          created_by: string | null;
          employee_record_id: string;
          event_payload: Json;
          event_type: string;
          id: string;
          organization_id: string;
          vacation_request_id: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          employee_record_id: string;
          event_payload?: Json;
          event_type: string;
          id?: string;
          organization_id: string;
          vacation_request_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          employee_record_id?: string;
          event_payload?: Json;
          event_type?: string;
          id?: string;
          organization_id?: string;
          vacation_request_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "vacation_request_events_employee_record_id_fkey";
            columns: ["employee_record_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "vacation_request_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "vacation_request_events_vacation_request_id_fkey";
            columns: ["vacation_request_id"];
            isOneToOne: false;
            referencedRelation: "vacation_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      vacation_requests: {
        Row: {
          approved_days_by_year: Json | null;
          cancellation_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          comment: string | null;
          created_at: string;
          day_portion: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_comment: string | null;
          employee_record_id: string;
          end_date: string;
          id: string;
          organization_id: string;
          requested_by: string | null;
          start_date: string;
          status: string;
          updated_at: string;
        };
        Insert: {
          approved_days_by_year?: Json | null;
          cancellation_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          comment?: string | null;
          created_at?: string;
          day_portion?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_comment?: string | null;
          employee_record_id: string;
          end_date: string;
          id?: string;
          organization_id: string;
          requested_by?: string | null;
          start_date: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          approved_days_by_year?: Json | null;
          cancellation_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          comment?: string | null;
          created_at?: string;
          day_portion?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_comment?: string | null;
          employee_record_id?: string;
          end_date?: string;
          id?: string;
          organization_id?: string;
          requested_by?: string | null;
          start_date?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "vacation_requests_employee_record_id_fkey";
            columns: ["employee_record_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "vacation_requests_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      werkflow_billing_mails: {
        Row: {
          attempts: number;
          created_at: string;
          delivery_problem: string | null;
          delivery_problem_at: string | null;
          failure_code: string | null;
          id: string;
          kind: string;
          organization_id: string | null;
          provider_message_id: string | null;
          recipient: string;
          sent_at: string | null;
          state: string;
          stripe_object_id: string;
          updated_at: string;
        };
        Insert: {
          attempts?: number;
          created_at?: string;
          delivery_problem?: string | null;
          delivery_problem_at?: string | null;
          failure_code?: string | null;
          id?: string;
          kind: string;
          organization_id?: string | null;
          provider_message_id?: string | null;
          recipient: string;
          sent_at?: string | null;
          state?: string;
          stripe_object_id: string;
          updated_at?: string;
        };
        Update: {
          attempts?: number;
          created_at?: string;
          delivery_problem?: string | null;
          delivery_problem_at?: string | null;
          failure_code?: string | null;
          id?: string;
          kind?: string;
          organization_id?: string | null;
          provider_message_id?: string | null;
          recipient?: string;
          sent_at?: string | null;
          state?: string;
          stripe_object_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "werkflow_billing_mails_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      werkflow_billing_page_signals: {
        Row: {
          id: string;
          organization_id: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "werkflow_billing_page_signals_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      werkflow_billing_reconciliations: {
        Row: {
          alarms_raised: number;
          complete: boolean;
          id: string;
          invoices_compared: number;
          mails_resent: number;
          ran_at: string;
        };
        Insert: {
          alarms_raised: number;
          complete: boolean;
          id?: string;
          invoices_compared: number;
          mails_resent: number;
          ran_at?: string;
        };
        Update: {
          alarms_raised?: number;
          complete?: boolean;
          id?: string;
          invoices_compared?: number;
          mails_resent?: number;
          ran_at?: string;
        };
        Relationships: [];
      };
      werkflow_billing_signals: {
        Row: {
          attempts: number;
          claimed_until: string | null;
          event_type: string;
          last_failure_code: string | null;
          received_at: string;
          settled_at: string | null;
          state: string;
          stripe_created_at: string;
          stripe_event_id: string;
        };
        Insert: {
          attempts?: number;
          claimed_until?: string | null;
          event_type: string;
          last_failure_code?: string | null;
          received_at?: string;
          settled_at?: string | null;
          state?: string;
          stripe_created_at: string;
          stripe_event_id: string;
        };
        Update: {
          attempts?: number;
          claimed_until?: string | null;
          event_type?: string;
          last_failure_code?: string | null;
          received_at?: string;
          settled_at?: string | null;
          state?: string;
          stripe_created_at?: string;
          stripe_event_id?: string;
        };
        Relationships: [];
      };
      werkflow_invoices: {
        Row: {
          buyer: Json;
          currency: string;
          due_cents: number;
          file_key: string;
          file_sha256: string;
          file_size_bytes: number;
          gross_cents: number;
          id: string;
          issue_date: string;
          issued_at: string;
          line_names: string[];
          net_cents: number;
          number: string;
          organization_id: string;
          paid_cents: number;
          payment_means: string;
          retain_until: string;
          rules_release: string;
          service_end: string | null;
          service_start: string | null;
          storno_of_invoice_id: string | null;
          stripe_credit_note_id: string | null;
          stripe_customer_id: string;
          stripe_event_id: string;
          stripe_invoice_id: string;
          tax_cents: number;
          type_code: string;
        };
        Insert: {
          buyer: Json;
          currency?: string;
          due_cents: number;
          file_key: string;
          file_sha256: string;
          file_size_bytes: number;
          gross_cents: number;
          id?: string;
          issue_date: string;
          issued_at?: string;
          line_names?: string[];
          net_cents: number;
          number: string;
          organization_id: string;
          paid_cents: number;
          payment_means: string;
          retain_until?: string;
          rules_release: string;
          service_end?: string | null;
          service_start?: string | null;
          storno_of_invoice_id?: string | null;
          stripe_credit_note_id?: string | null;
          stripe_customer_id: string;
          stripe_event_id: string;
          stripe_invoice_id: string;
          tax_cents: number;
          type_code?: string;
        };
        Update: {
          buyer?: Json;
          currency?: string;
          due_cents?: number;
          file_key?: string;
          file_sha256?: string;
          file_size_bytes?: number;
          gross_cents?: number;
          id?: string;
          issue_date?: string;
          issued_at?: string;
          line_names?: string[];
          net_cents?: number;
          number?: string;
          organization_id?: string;
          paid_cents?: number;
          payment_means?: string;
          retain_until?: string;
          rules_release?: string;
          service_end?: string | null;
          service_start?: string | null;
          storno_of_invoice_id?: string | null;
          stripe_credit_note_id?: string | null;
          stripe_customer_id?: string;
          stripe_event_id?: string;
          stripe_invoice_id?: string;
          tax_cents?: number;
          type_code?: string;
        };
        Relationships: [
          {
            foreignKeyName: "werkflow_invoices_storno_of_invoice_id_fkey";
            columns: ["storno_of_invoice_id"];
            isOneToOne: false;
            referencedRelation: "werkflow_invoices";
            referencedColumns: ["id"];
          },
        ];
      };
      werkflow_subscriptions: {
        Row: {
          cancel_at_period_end: boolean;
          cancellation_reason: string | null;
          checkout_attempt: number;
          checkout_claimed_until: string | null;
          checkout_expires_at: string | null;
          checkout_session_id: string | null;
          checkout_url: string | null;
          created_at: string;
          current_period_end: string | null;
          duplicate_subscription_ids: string[];
          failed_duplicate_refunds: Json;
          holds_subscription: boolean;
          linked_at: string | null;
          organization_id: string;
          read_at_by_subscription: Json;
          reserved_by: string | null;
          runs_subscription: boolean;
          settled_duplicate_subscription_ids: string[];
          status: string | null;
          stripe_customer_id: string;
          stripe_subscription_id: string | null;
          updated_at: string;
        };
        Insert: {
          cancel_at_period_end?: boolean;
          cancellation_reason?: string | null;
          checkout_attempt?: number;
          checkout_claimed_until?: string | null;
          checkout_expires_at?: string | null;
          checkout_session_id?: string | null;
          checkout_url?: string | null;
          created_at?: string;
          current_period_end?: string | null;
          duplicate_subscription_ids?: string[];
          failed_duplicate_refunds?: Json;
          holds_subscription?: boolean;
          linked_at?: string | null;
          organization_id: string;
          read_at_by_subscription?: Json;
          reserved_by?: string | null;
          runs_subscription?: boolean;
          settled_duplicate_subscription_ids?: string[];
          status?: string | null;
          stripe_customer_id: string;
          stripe_subscription_id?: string | null;
          updated_at?: string;
        };
        Update: {
          cancel_at_period_end?: boolean;
          cancellation_reason?: string | null;
          checkout_attempt?: number;
          checkout_claimed_until?: string | null;
          checkout_expires_at?: string | null;
          checkout_session_id?: string | null;
          checkout_url?: string | null;
          created_at?: string;
          current_period_end?: string | null;
          duplicate_subscription_ids?: string[];
          failed_duplicate_refunds?: Json;
          holds_subscription?: boolean;
          linked_at?: string | null;
          organization_id?: string;
          read_at_by_subscription?: Json;
          reserved_by?: string | null;
          runs_subscription?: boolean;
          settled_duplicate_subscription_ids?: string[];
          status?: string | null;
          stripe_customer_id?: string;
          stripe_subscription_id?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      work_artifact_actions: {
        Row: {
          action_type: Database["public"]["Enums"]["work_artifact_action_type"];
          artifact_id: string;
          capture_method: string | null;
          comment: string | null;
          created_at: string;
          created_by: string;
          id: string;
          organization_id: string;
          reason: string | null;
          responsibility_snapshot: Json | null;
          revision_id: string;
          signature_document_id: string | null;
          signer_company_context: string | null;
          signer_name: string | null;
          signer_relationship: string | null;
          signer_role: string | null;
          witness_context: string | null;
          wording_snapshot: string | null;
        };
        Insert: {
          action_type: Database["public"]["Enums"]["work_artifact_action_type"];
          artifact_id: string;
          capture_method?: string | null;
          comment?: string | null;
          created_at?: string;
          created_by: string;
          id: string;
          organization_id: string;
          reason?: string | null;
          responsibility_snapshot?: Json | null;
          revision_id: string;
          signature_document_id?: string | null;
          signer_company_context?: string | null;
          signer_name?: string | null;
          signer_relationship?: string | null;
          signer_role?: string | null;
          witness_context?: string | null;
          wording_snapshot?: string | null;
        };
        Update: {
          action_type?: Database["public"]["Enums"]["work_artifact_action_type"];
          artifact_id?: string;
          capture_method?: string | null;
          comment?: string | null;
          created_at?: string;
          created_by?: string;
          id?: string;
          organization_id?: string;
          reason?: string | null;
          responsibility_snapshot?: Json | null;
          revision_id?: string;
          signature_document_id?: string | null;
          signer_company_context?: string | null;
          signer_name?: string | null;
          signer_relationship?: string | null;
          signer_role?: string | null;
          witness_context?: string | null;
          wording_snapshot?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "work_artifact_actions_artifact_fkey";
            columns: ["artifact_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_artifacts";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_artifact_actions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_artifact_actions_revision_fkey";
            columns: ["revision_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_artifact_revisions";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_artifact_actions_signature_document_id_fkey";
            columns: ["signature_document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_artifact_actions_signature_document_id_fkey";
            columns: ["signature_document_id"];
            isOneToOne: false;
            referencedRelation: "ordinary_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      work_artifact_change_details: {
        Row: {
          actual_labor_minutes: number | null;
          actual_material_summary: string | null;
          authorization_channel:
            | Database["public"]["Enums"]["work_artifact_change_authorization_channel"]
            | null;
          authorization_state: Database["public"]["Enums"]["work_artifact_change_authorization_state"];
          authorized_by: string | null;
          authorized_on: string | null;
          change_description: string;
          change_reason: string;
          expected_labor_minutes: number | null;
          expected_material_summary: string | null;
          organization_id: string;
          price_basis:
            | Database["public"]["Enums"]["work_artifact_change_price_basis"]
            | null;
          requested_by_context: string;
          revision_id: string;
          schedule_impact: string | null;
        };
        Insert: {
          actual_labor_minutes?: number | null;
          actual_material_summary?: string | null;
          authorization_channel?:
            | Database["public"]["Enums"]["work_artifact_change_authorization_channel"]
            | null;
          authorization_state?: Database["public"]["Enums"]["work_artifact_change_authorization_state"];
          authorized_by?: string | null;
          authorized_on?: string | null;
          change_description: string;
          change_reason: string;
          expected_labor_minutes?: number | null;
          expected_material_summary?: string | null;
          organization_id: string;
          price_basis?:
            | Database["public"]["Enums"]["work_artifact_change_price_basis"]
            | null;
          requested_by_context: string;
          revision_id: string;
          schedule_impact?: string | null;
        };
        Update: {
          actual_labor_minutes?: number | null;
          actual_material_summary?: string | null;
          authorization_channel?:
            | Database["public"]["Enums"]["work_artifact_change_authorization_channel"]
            | null;
          authorization_state?: Database["public"]["Enums"]["work_artifact_change_authorization_state"];
          authorized_by?: string | null;
          authorized_on?: string | null;
          change_description?: string;
          change_reason?: string;
          expected_labor_minutes?: number | null;
          expected_material_summary?: string | null;
          organization_id?: string;
          price_basis?:
            | Database["public"]["Enums"]["work_artifact_change_price_basis"]
            | null;
          requested_by_context?: string;
          revision_id?: string;
          schedule_impact?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "work_artifact_change_details_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_artifact_change_details_revision_fkey";
            columns: ["revision_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_artifact_revisions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      work_artifact_defect_details: {
        Row: {
          description: string;
          due_date: string | null;
          location: string;
          organization_id: string;
          proposed_resolution: string | null;
          resolution_summary: string | null;
          responsibility_context: string | null;
          responsible_employee_record_id: string | null;
          revision_id: string;
          severity: Database["public"]["Enums"]["work_artifact_defect_severity"];
          state: Database["public"]["Enums"]["work_artifact_defect_state"];
        };
        Insert: {
          description: string;
          due_date?: string | null;
          location: string;
          organization_id: string;
          proposed_resolution?: string | null;
          resolution_summary?: string | null;
          responsibility_context?: string | null;
          responsible_employee_record_id?: string | null;
          revision_id: string;
          severity: Database["public"]["Enums"]["work_artifact_defect_severity"];
          state?: Database["public"]["Enums"]["work_artifact_defect_state"];
        };
        Update: {
          description?: string;
          due_date?: string | null;
          location?: string;
          organization_id?: string;
          proposed_resolution?: string | null;
          resolution_summary?: string | null;
          responsibility_context?: string | null;
          responsible_employee_record_id?: string | null;
          revision_id?: string;
          severity?: Database["public"]["Enums"]["work_artifact_defect_severity"];
          state?: Database["public"]["Enums"]["work_artifact_defect_state"];
        };
        Relationships: [
          {
            foreignKeyName: "work_artifact_defect_details_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_artifact_defect_details_responsible_employee_record_i_fkey";
            columns: ["responsible_employee_record_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_artifact_defect_details_revision_fkey";
            columns: ["revision_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_artifact_revisions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      work_artifact_draft_operations: {
        Row: {
          actor_id: string;
          captured_at: string;
          created_at: string;
          id: string;
          organization_id: string;
          request_hash: string;
          result_payload: Json;
          revision_id: string;
          sent_at: string;
        };
        Insert: {
          actor_id: string;
          captured_at: string;
          created_at?: string;
          id: string;
          organization_id: string;
          request_hash: string;
          result_payload: Json;
          revision_id: string;
          sent_at: string;
        };
        Update: {
          actor_id?: string;
          captured_at?: string;
          created_at?: string;
          id?: string;
          organization_id?: string;
          request_hash?: string;
          result_payload?: Json;
          revision_id?: string;
          sent_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "work_artifact_draft_operations_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_artifact_draft_operations_revision_fkey";
            columns: ["revision_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_artifact_revisions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      work_artifact_measurement_lines: {
        Row: {
          description: string;
          id: string;
          line_number: number;
          location: string | null;
          note: string | null;
          organization_id: string;
          quantity: number;
          revision_id: string;
          unit: Database["public"]["Enums"]["work_artifact_measurement_unit"];
        };
        Insert: {
          description: string;
          id: string;
          line_number: number;
          location?: string | null;
          note?: string | null;
          organization_id: string;
          quantity: number;
          revision_id: string;
          unit: Database["public"]["Enums"]["work_artifact_measurement_unit"];
        };
        Update: {
          description?: string;
          id?: string;
          line_number?: number;
          location?: string | null;
          note?: string | null;
          organization_id?: string;
          quantity?: number;
          revision_id?: string;
          unit?: Database["public"]["Enums"]["work_artifact_measurement_unit"];
        };
        Relationships: [
          {
            foreignKeyName: "work_artifact_measurement_lines_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_artifact_measurement_lines_revision_fkey";
            columns: ["revision_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_artifact_revisions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      work_artifact_revision_documents: {
        Row: {
          content_hash: string | null;
          created_at: string;
          created_by: string;
          description: string | null;
          document_id: string;
          id: string;
          organization_id: string;
          relation: Database["public"]["Enums"]["work_artifact_document_relation"];
          renderer_version: string | null;
          revision_id: string;
        };
        Insert: {
          content_hash?: string | null;
          created_at?: string;
          created_by: string;
          description?: string | null;
          document_id: string;
          id: string;
          organization_id: string;
          relation: Database["public"]["Enums"]["work_artifact_document_relation"];
          renderer_version?: string | null;
          revision_id: string;
        };
        Update: {
          content_hash?: string | null;
          created_at?: string;
          created_by?: string;
          description?: string | null;
          document_id?: string;
          id?: string;
          organization_id?: string;
          relation?: Database["public"]["Enums"]["work_artifact_document_relation"];
          renderer_version?: string | null;
          revision_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "work_artifact_revision_documents_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_artifact_revision_documents_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "ordinary_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_artifact_revision_documents_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_artifact_revision_documents_revision_fkey";
            columns: ["revision_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_artifact_revisions";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      work_artifact_revision_sources: {
        Row: {
          created_at: string;
          created_by: string;
          description: string | null;
          id: string;
          inventory_movement_id: string | null;
          organization_id: string;
          revision_id: string;
          time_entry_id: string | null;
          time_segment_id: string | null;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          description?: string | null;
          id: string;
          inventory_movement_id?: string | null;
          organization_id: string;
          revision_id: string;
          time_entry_id?: string | null;
          time_segment_id?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          description?: string | null;
          id?: string;
          inventory_movement_id?: string | null;
          organization_id?: string;
          revision_id?: string;
          time_entry_id?: string | null;
          time_segment_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "work_artifact_revision_sources_inventory_movement_id_fkey";
            columns: ["inventory_movement_id"];
            isOneToOne: false;
            referencedRelation: "inventory_movements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_artifact_revision_sources_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_artifact_revision_sources_revision_fkey";
            columns: ["revision_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_artifact_revisions";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_artifact_revision_sources_time_entry_id_fkey";
            columns: ["time_entry_id"];
            isOneToOne: false;
            referencedRelation: "time_entries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_artifact_revision_sources_time_segment_fkey";
            columns: ["time_segment_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "time_segments";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      work_artifact_revisions: {
        Row: {
          artifact_id: string;
          captured_at: string;
          correction_reason: string | null;
          corrects_revision_id: string | null;
          created_at: string;
          created_by: string;
          customer_statement: string | null;
          decisions: string | null;
          deliveries: string | null;
          draft_changed_at: string | null;
          id: string;
          impediments: string | null;
          instruction_item_id: string | null;
          kind: Database["public"]["Enums"]["work_artifact_kind"];
          materials_summary: string | null;
          measurement_date: string | null;
          measurement_location: string | null;
          measurement_notes: string | null;
          next_visit_at: string | null;
          notable_events: string | null;
          organization_id: string;
          outstanding_work: string | null;
          people_present: string | null;
          performed_work: string | null;
          progress: string | null;
          requires_customer_response: boolean;
          requires_signature: boolean;
          revision_number: number;
          site_conditions: string | null;
          site_id: string | null;
          summary: string | null;
          title: string;
          visibility: Database["public"]["Enums"]["work_artifact_visibility"];
          visit_ended_at: string | null;
          visit_started_at: string | null;
          weather_conditions: string | null;
          work_date: string | null;
        };
        Insert: {
          artifact_id: string;
          captured_at: string;
          correction_reason?: string | null;
          corrects_revision_id?: string | null;
          created_at?: string;
          created_by: string;
          customer_statement?: string | null;
          decisions?: string | null;
          deliveries?: string | null;
          draft_changed_at?: string | null;
          id: string;
          impediments?: string | null;
          instruction_item_id?: string | null;
          kind: Database["public"]["Enums"]["work_artifact_kind"];
          materials_summary?: string | null;
          measurement_date?: string | null;
          measurement_location?: string | null;
          measurement_notes?: string | null;
          next_visit_at?: string | null;
          notable_events?: string | null;
          organization_id: string;
          outstanding_work?: string | null;
          people_present?: string | null;
          performed_work?: string | null;
          progress?: string | null;
          requires_customer_response?: boolean;
          requires_signature?: boolean;
          revision_number: number;
          site_conditions?: string | null;
          site_id?: string | null;
          summary?: string | null;
          title: string;
          visibility: Database["public"]["Enums"]["work_artifact_visibility"];
          visit_ended_at?: string | null;
          visit_started_at?: string | null;
          weather_conditions?: string | null;
          work_date?: string | null;
        };
        Update: {
          artifact_id?: string;
          captured_at?: string;
          correction_reason?: string | null;
          corrects_revision_id?: string | null;
          created_at?: string;
          created_by?: string;
          customer_statement?: string | null;
          decisions?: string | null;
          deliveries?: string | null;
          draft_changed_at?: string | null;
          id?: string;
          impediments?: string | null;
          instruction_item_id?: string | null;
          kind?: Database["public"]["Enums"]["work_artifact_kind"];
          materials_summary?: string | null;
          measurement_date?: string | null;
          measurement_location?: string | null;
          measurement_notes?: string | null;
          next_visit_at?: string | null;
          notable_events?: string | null;
          organization_id?: string;
          outstanding_work?: string | null;
          people_present?: string | null;
          performed_work?: string | null;
          progress?: string | null;
          requires_customer_response?: boolean;
          requires_signature?: boolean;
          revision_number?: number;
          site_conditions?: string | null;
          site_id?: string | null;
          summary?: string | null;
          title?: string;
          visibility?: Database["public"]["Enums"]["work_artifact_visibility"];
          visit_ended_at?: string | null;
          visit_started_at?: string | null;
          weather_conditions?: string | null;
          work_date?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "work_artifact_revisions_artifact_fkey";
            columns: ["artifact_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_artifacts";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_artifact_revisions_corrects_fkey";
            columns: ["corrects_revision_id"];
            isOneToOne: false;
            referencedRelation: "work_artifact_revisions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_artifact_revisions_instruction_item_id_fkey";
            columns: ["instruction_item_id"];
            isOneToOne: false;
            referencedRelation: "job_instruction_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_artifact_revisions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_artifact_revisions_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "client_sites";
            referencedColumns: ["id"];
          },
        ];
      };
      work_artifact_signature_uploads: {
        Row: {
          artifact_id: string;
          created_at: string;
          created_by: string;
          document_id: string;
          organization_id: string;
          revision_id: string | null;
        };
        Insert: {
          artifact_id: string;
          created_at?: string;
          created_by: string;
          document_id: string;
          organization_id: string;
          revision_id?: string | null;
        };
        Update: {
          artifact_id?: string;
          created_at?: string;
          created_by?: string;
          document_id?: string;
          organization_id?: string;
          revision_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "work_artifact_signature_uploads_artifact_id_fkey";
            columns: ["artifact_id"];
            isOneToOne: false;
            referencedRelation: "work_artifacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_artifact_signature_uploads_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_artifact_signature_uploads_revision_id_fkey";
            columns: ["revision_id"];
            isOneToOne: false;
            referencedRelation: "work_artifact_revisions";
            referencedColumns: ["id"];
          },
        ];
      };
      work_artifacts: {
        Row: {
          created_at: string;
          created_by: string;
          current_revision_id: string | null;
          id: string;
          job_id: string | null;
          kind: Database["public"]["Enums"]["work_artifact_kind"];
          organization_id: string;
          project_id: string | null;
          status: Database["public"]["Enums"]["work_artifact_status"];
          updated_at: string;
          version: number;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          current_revision_id?: string | null;
          id: string;
          job_id?: string | null;
          kind: Database["public"]["Enums"]["work_artifact_kind"];
          organization_id: string;
          project_id?: string | null;
          status?: Database["public"]["Enums"]["work_artifact_status"];
          updated_at?: string;
          version?: number;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          current_revision_id?: string | null;
          id?: string;
          job_id?: string | null;
          kind?: Database["public"]["Enums"]["work_artifact_kind"];
          organization_id?: string;
          project_id?: string | null;
          status?: Database["public"]["Enums"]["work_artifact_status"];
          updated_at?: string;
          version?: number;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "work_artifacts_current_revision_fkey";
            columns: ["current_revision_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_artifact_revisions";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_artifacts_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_artifacts_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_artifacts_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      work_billing_parties: {
        Row: {
          client_id: string;
          created_at: string;
          id: string;
          job_id: string | null;
          organization_id: string;
          project_id: string | null;
          recipient_address: string | null;
          recipient_client_id: string;
          recipient_name: string;
          request_id: string | null;
          service_case_id: string | null;
          set_by: string | null;
          source: string;
          version: number;
          work_id: string;
        };
        Insert: {
          client_id: string;
          created_at?: string;
          id?: string;
          job_id?: string | null;
          organization_id: string;
          project_id?: string | null;
          recipient_address?: string | null;
          recipient_client_id: string;
          recipient_name: string;
          request_id?: string | null;
          service_case_id?: string | null;
          set_by?: string | null;
          source: string;
          version: number;
          work_id: string;
        };
        Update: {
          client_id?: string;
          created_at?: string;
          id?: string;
          job_id?: string | null;
          organization_id?: string;
          project_id?: string | null;
          recipient_address?: string | null;
          recipient_client_id?: string;
          recipient_name?: string;
          request_id?: string | null;
          service_case_id?: string | null;
          set_by?: string | null;
          source?: string;
          version?: number;
          work_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "work_billing_parties_client_fk";
            columns: ["client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_billing_parties_job_fk";
            columns: ["job_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_billing_parties_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_billing_parties_project_fk";
            columns: ["project_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_billing_parties_recipient_fk";
            columns: ["recipient_client_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_billing_parties_request_fk";
            columns: ["request_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "client_requests";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_billing_parties_service_case_fk";
            columns: ["service_case_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "service_cases";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      work_blocker_events: {
        Row: {
          after_state: Json | null;
          before_state: Json | null;
          blocker_id: string;
          created_at: string;
          created_by: string | null;
          event_type: string;
          id: string;
          organization_id: string;
        };
        Insert: {
          after_state?: Json | null;
          before_state?: Json | null;
          blocker_id: string;
          created_at?: string;
          created_by?: string | null;
          event_type: string;
          id?: string;
          organization_id: string;
        };
        Update: {
          after_state?: Json | null;
          before_state?: Json | null;
          blocker_id?: string;
          created_at?: string;
          created_by?: string | null;
          event_type?: string;
          id?: string;
          organization_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "work_blocker_events_blocker_id_fkey";
            columns: ["blocker_id"];
            isOneToOne: false;
            referencedRelation: "work_blockers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_blocker_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      work_blockers: {
        Row: {
          created_at: string;
          created_by: string | null;
          details: string | null;
          id: string;
          instruction_item_id: string | null;
          is_legacy: boolean;
          job_id: string | null;
          kind: Database["public"]["Enums"]["work_blocker_kind"];
          legacy_source: string | null;
          next_review_date: string | null;
          organization_id: string;
          parent_project_parking_blocker_id: string | null;
          project_id: string | null;
          reason: Database["public"]["Enums"]["work_blocker_reason"] | null;
          resolution_note: string | null;
          resolved_at: string | null;
          resolved_by: string | null;
          responsible_employee_record_id: string | null;
          state: Database["public"]["Enums"]["work_blocker_state"];
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          details?: string | null;
          id?: string;
          instruction_item_id?: string | null;
          is_legacy?: boolean;
          job_id?: string | null;
          kind?: Database["public"]["Enums"]["work_blocker_kind"];
          legacy_source?: string | null;
          next_review_date?: string | null;
          organization_id: string;
          parent_project_parking_blocker_id?: string | null;
          project_id?: string | null;
          reason?: Database["public"]["Enums"]["work_blocker_reason"] | null;
          resolution_note?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          responsible_employee_record_id?: string | null;
          state?: Database["public"]["Enums"]["work_blocker_state"];
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          details?: string | null;
          id?: string;
          instruction_item_id?: string | null;
          is_legacy?: boolean;
          job_id?: string | null;
          kind?: Database["public"]["Enums"]["work_blocker_kind"];
          legacy_source?: string | null;
          next_review_date?: string | null;
          organization_id?: string;
          parent_project_parking_blocker_id?: string | null;
          project_id?: string | null;
          reason?: Database["public"]["Enums"]["work_blocker_reason"] | null;
          resolution_note?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          responsible_employee_record_id?: string | null;
          state?: Database["public"]["Enums"]["work_blocker_state"];
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "work_blockers_instruction_item_id_fkey";
            columns: ["instruction_item_id"];
            isOneToOne: false;
            referencedRelation: "job_instruction_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_blockers_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_blockers_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_blockers_parent_project_parking_blocker_id_fkey";
            columns: ["parent_project_parking_blocker_id"];
            isOneToOne: false;
            referencedRelation: "work_blockers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_blockers_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_blockers_responsible_employee_record_id_fkey";
            columns: ["responsible_employee_record_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id"];
          },
        ];
      };
      work_charging_bases: {
        Row: {
          attempt_key: string;
          created_at: string;
          created_by: string | null;
          fixed_price_cents: number | null;
          fixed_price_text: string | null;
          id: string;
          job_id: string | null;
          kind: string;
          note: string;
          order_channel: string;
          ordered_by_name: string;
          ordered_on: string;
          organization_id: string;
          pricing: Json | null;
          project_id: string | null;
          reason: string | null;
          replaces_id: string | null;
          skonto_tiers: Json;
          version: number;
          work_id: string;
        };
        Insert: {
          attempt_key: string;
          created_at?: string;
          created_by?: string | null;
          fixed_price_cents?: number | null;
          fixed_price_text?: string | null;
          id?: string;
          job_id?: string | null;
          kind: string;
          note?: string;
          order_channel: string;
          ordered_by_name: string;
          ordered_on: string;
          organization_id: string;
          pricing?: Json | null;
          project_id?: string | null;
          reason?: string | null;
          replaces_id?: string | null;
          skonto_tiers?: Json;
          version: number;
          work_id: string;
        };
        Update: {
          attempt_key?: string;
          created_at?: string;
          created_by?: string | null;
          fixed_price_cents?: number | null;
          fixed_price_text?: string | null;
          id?: string;
          job_id?: string | null;
          kind?: string;
          note?: string;
          order_channel?: string;
          ordered_by_name?: string;
          ordered_on?: string;
          organization_id?: string;
          pricing?: Json | null;
          project_id?: string | null;
          reason?: string | null;
          replaces_id?: string | null;
          skonto_tiers?: Json;
          version?: number;
          work_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "work_charging_bases_job_fk";
            columns: ["job_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_charging_bases_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_charging_bases_project_fk";
            columns: ["project_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_charging_bases_replaces_fk";
            columns: ["replaces_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_charging_bases";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      work_dependencies: {
        Row: {
          artifact_approval_action_id: string | null;
          created_at: string;
          created_by: string | null;
          declared_kind:
            | Database["public"]["Enums"]["work_declared_dependency_kind"]
            | null;
          dependent_job_id: string | null;
          dependent_project_id: string | null;
          description: string | null;
          effect: Database["public"]["Enums"]["work_dependency_effect"];
          id: string;
          manual_state:
            | Database["public"]["Enums"]["work_dependency_manual_state"]
            | null;
          organization_id: string;
          predecessor_instruction_item_id: string | null;
          predecessor_job_id: string | null;
          predecessor_project_id: string | null;
          removed_at: string | null;
          removed_by: string | null;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        Insert: {
          artifact_approval_action_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          declared_kind?:
            | Database["public"]["Enums"]["work_declared_dependency_kind"]
            | null;
          dependent_job_id?: string | null;
          dependent_project_id?: string | null;
          description?: string | null;
          effect: Database["public"]["Enums"]["work_dependency_effect"];
          id?: string;
          manual_state?:
            | Database["public"]["Enums"]["work_dependency_manual_state"]
            | null;
          organization_id: string;
          predecessor_instruction_item_id?: string | null;
          predecessor_job_id?: string | null;
          predecessor_project_id?: string | null;
          removed_at?: string | null;
          removed_by?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Update: {
          artifact_approval_action_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          declared_kind?:
            | Database["public"]["Enums"]["work_declared_dependency_kind"]
            | null;
          dependent_job_id?: string | null;
          dependent_project_id?: string | null;
          description?: string | null;
          effect?: Database["public"]["Enums"]["work_dependency_effect"];
          id?: string;
          manual_state?:
            | Database["public"]["Enums"]["work_dependency_manual_state"]
            | null;
          organization_id?: string;
          predecessor_instruction_item_id?: string | null;
          predecessor_job_id?: string | null;
          predecessor_project_id?: string | null;
          removed_at?: string | null;
          removed_by?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "work_dependencies_artifact_approval_action_id_fkey";
            columns: ["artifact_approval_action_id"];
            isOneToOne: false;
            referencedRelation: "work_artifact_actions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_dependencies_dependent_job_id_fkey";
            columns: ["dependent_job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_dependencies_dependent_project_id_fkey";
            columns: ["dependent_project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_dependencies_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_dependencies_predecessor_instruction_item_id_fkey";
            columns: ["predecessor_instruction_item_id"];
            isOneToOne: false;
            referencedRelation: "job_instruction_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_dependencies_predecessor_job_id_fkey";
            columns: ["predecessor_job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_dependencies_predecessor_project_id_fkey";
            columns: ["predecessor_project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      work_dependency_events: {
        Row: {
          after_state: Json | null;
          before_state: Json | null;
          created_at: string;
          created_by: string | null;
          dependency_id: string;
          event_type: string;
          id: string;
          organization_id: string;
          reason: string | null;
        };
        Insert: {
          after_state?: Json | null;
          before_state?: Json | null;
          created_at?: string;
          created_by?: string | null;
          dependency_id: string;
          event_type: string;
          id?: string;
          organization_id: string;
          reason?: string | null;
        };
        Update: {
          after_state?: Json | null;
          before_state?: Json | null;
          created_at?: string;
          created_by?: string | null;
          dependency_id?: string;
          event_type?: string;
          id?: string;
          organization_id?: string;
          reason?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "work_dependency_events_dependency_id_fkey";
            columns: ["dependency_id"];
            isOneToOne: false;
            referencedRelation: "work_dependencies";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_dependency_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      work_execution_events: {
        Row: {
          created_at: string;
          created_by: string | null;
          event_payload: Json;
          event_type: string;
          from_state:
            | Database["public"]["Enums"]["work_execution_state"]
            | null;
          gate_fingerprint: string;
          gate_snapshot: Json;
          id: string;
          job_id: string | null;
          organization_id: string;
          previous_version: number;
          project_id: string | null;
          reason: string | null;
          resulting_version: number;
          to_state: Database["public"]["Enums"]["work_execution_state"] | null;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          event_payload?: Json;
          event_type: string;
          from_state?:
            | Database["public"]["Enums"]["work_execution_state"]
            | null;
          gate_fingerprint: string;
          gate_snapshot?: Json;
          id?: string;
          job_id?: string | null;
          organization_id: string;
          previous_version: number;
          project_id?: string | null;
          reason?: string | null;
          resulting_version: number;
          to_state?: Database["public"]["Enums"]["work_execution_state"] | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          event_payload?: Json;
          event_type?: string;
          from_state?:
            | Database["public"]["Enums"]["work_execution_state"]
            | null;
          gate_fingerprint?: string;
          gate_snapshot?: Json;
          id?: string;
          job_id?: string | null;
          organization_id?: string;
          previous_version?: number;
          project_id?: string | null;
          reason?: string | null;
          resulting_version?: number;
          to_state?: Database["public"]["Enums"]["work_execution_state"] | null;
        };
        Relationships: [
          {
            foreignKeyName: "work_execution_events_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_execution_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_execution_events_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      work_handover_draft_items: {
        Row: {
          child_handover_release_id: string | null;
          created_at: string;
          created_by: string;
          customer_label: string;
          document_id: string | null;
          document_storage_path: string | null;
          document_version_number: number | null;
          id: string;
          organization_id: string;
          package_id: string;
          sort_order: number;
          source_kind: Database["public"]["Enums"]["work_handover_source_kind"];
          work_artifact_revision_id: string | null;
        };
        Insert: {
          child_handover_release_id?: string | null;
          created_at?: string;
          created_by: string;
          customer_label: string;
          document_id?: string | null;
          document_storage_path?: string | null;
          document_version_number?: number | null;
          id: string;
          organization_id: string;
          package_id: string;
          sort_order: number;
          source_kind: Database["public"]["Enums"]["work_handover_source_kind"];
          work_artifact_revision_id?: string | null;
        };
        Update: {
          child_handover_release_id?: string | null;
          created_at?: string;
          created_by?: string;
          customer_label?: string;
          document_id?: string | null;
          document_storage_path?: string | null;
          document_version_number?: number | null;
          id?: string;
          organization_id?: string;
          package_id?: string;
          sort_order?: number;
          source_kind?: Database["public"]["Enums"]["work_handover_source_kind"];
          work_artifact_revision_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "work_handover_draft_items_child_handover_release_fkey";
            columns: ["child_handover_release_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_handover_releases";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_handover_draft_items_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_handover_draft_items_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "ordinary_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_handover_draft_items_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_handover_draft_items_package_fkey";
            columns: ["package_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_handover_packages";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_handover_draft_items_work_artifact_revision_id_fkey";
            columns: ["work_artifact_revision_id"];
            isOneToOne: false;
            referencedRelation: "work_artifact_revisions";
            referencedColumns: ["id"];
          },
        ];
      };
      work_handover_events: {
        Row: {
          created_at: string;
          created_by: string;
          event_payload: Json;
          event_type: Database["public"]["Enums"]["work_handover_event_type"];
          from_state:
            | Database["public"]["Enums"]["work_handover_package_state"]
            | null;
          id: string;
          organization_id: string;
          package_id: string;
          previous_release_id: string | null;
          reason: string | null;
          release_id: string | null;
          request_fingerprint: string | null;
          request_id: string | null;
          to_state:
            | Database["public"]["Enums"]["work_handover_package_state"]
            | null;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          event_payload?: Json;
          event_type: Database["public"]["Enums"]["work_handover_event_type"];
          from_state?:
            | Database["public"]["Enums"]["work_handover_package_state"]
            | null;
          id: string;
          organization_id: string;
          package_id: string;
          previous_release_id?: string | null;
          reason?: string | null;
          release_id?: string | null;
          request_fingerprint?: string | null;
          request_id?: string | null;
          to_state?:
            | Database["public"]["Enums"]["work_handover_package_state"]
            | null;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          event_payload?: Json;
          event_type?: Database["public"]["Enums"]["work_handover_event_type"];
          from_state?:
            | Database["public"]["Enums"]["work_handover_package_state"]
            | null;
          id?: string;
          organization_id?: string;
          package_id?: string;
          previous_release_id?: string | null;
          reason?: string | null;
          release_id?: string | null;
          request_fingerprint?: string | null;
          request_id?: string | null;
          to_state?:
            | Database["public"]["Enums"]["work_handover_package_state"]
            | null;
        };
        Relationships: [
          {
            foreignKeyName: "work_handover_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_handover_events_package_fkey";
            columns: ["package_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_handover_packages";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_handover_events_previous_release_fkey";
            columns: ["previous_release_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_handover_releases";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_handover_events_release_fkey";
            columns: ["release_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_handover_releases";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      work_handover_packages: {
        Row: {
          created_at: string;
          created_by: string;
          current_release_id: string | null;
          id: string;
          job_id: string | null;
          organization_id: string;
          project_id: string | null;
          state: Database["public"]["Enums"]["work_handover_package_state"];
          updated_at: string;
          updated_by: string;
          version: number;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          current_release_id?: string | null;
          id: string;
          job_id?: string | null;
          organization_id: string;
          project_id?: string | null;
          state?: Database["public"]["Enums"]["work_handover_package_state"];
          updated_at?: string;
          updated_by: string;
          version?: number;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          current_release_id?: string | null;
          id?: string;
          job_id?: string | null;
          organization_id?: string;
          project_id?: string | null;
          state?: Database["public"]["Enums"]["work_handover_package_state"];
          updated_at?: string;
          updated_by?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "work_handover_packages_current_release_fkey";
            columns: ["current_release_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_handover_releases";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_handover_packages_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_handover_packages_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_handover_packages_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      work_handover_release_items: {
        Row: {
          child_handover_release_id: string | null;
          customer_label: string;
          customer_payload: Json;
          document_id: string | null;
          document_storage_path: string | null;
          document_version_number: number | null;
          id: string;
          organization_id: string;
          release_id: string;
          sort_order: number;
          source_kind: Database["public"]["Enums"]["work_handover_source_kind"];
          work_artifact_revision_id: string | null;
        };
        Insert: {
          child_handover_release_id?: string | null;
          customer_label: string;
          customer_payload: Json;
          document_id?: string | null;
          document_storage_path?: string | null;
          document_version_number?: number | null;
          id: string;
          organization_id: string;
          release_id: string;
          sort_order: number;
          source_kind: Database["public"]["Enums"]["work_handover_source_kind"];
          work_artifact_revision_id?: string | null;
        };
        Update: {
          child_handover_release_id?: string | null;
          customer_label?: string;
          customer_payload?: Json;
          document_id?: string | null;
          document_storage_path?: string | null;
          document_version_number?: number | null;
          id?: string;
          organization_id?: string;
          release_id?: string;
          sort_order?: number;
          source_kind?: Database["public"]["Enums"]["work_handover_source_kind"];
          work_artifact_revision_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "work_handover_release_items_child_handover_release_fkey";
            columns: ["child_handover_release_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_handover_releases";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_handover_release_items_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_handover_release_items_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "ordinary_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_handover_release_items_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_handover_release_items_release_fkey";
            columns: ["release_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_handover_releases";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_handover_release_items_work_artifact_revision_id_fkey";
            columns: ["work_artifact_revision_id"];
            isOneToOne: false;
            referencedRelation: "work_artifact_revisions";
            referencedColumns: ["id"];
          },
        ];
      };
      work_handover_releases: {
        Row: {
          commercial_readiness: Database["public"]["Enums"]["work_handover_commercial_readiness_state"];
          content_hash: string;
          created_at: string;
          gate_fingerprint: string;
          gate_snapshot: Json;
          id: string;
          material_summary: Json;
          organization_id: string;
          overridden_gates: Json;
          override_reason: string | null;
          package_document_id: string;
          package_id: string;
          previous_release_id: string | null;
          release_number: number;
          renderer_version: string;
          request_id: string;
          responsibility_snapshot: Json;
          reviewed_at: string;
          reviewed_by: string;
          target_snapshot: Json;
          time_summary: Json;
          unassessed_facts: Json;
        };
        Insert: {
          commercial_readiness: Database["public"]["Enums"]["work_handover_commercial_readiness_state"];
          content_hash: string;
          created_at?: string;
          gate_fingerprint: string;
          gate_snapshot: Json;
          id: string;
          material_summary?: Json;
          organization_id: string;
          overridden_gates?: Json;
          override_reason?: string | null;
          package_document_id: string;
          package_id: string;
          previous_release_id?: string | null;
          release_number: number;
          renderer_version: string;
          request_id: string;
          responsibility_snapshot: Json;
          reviewed_at?: string;
          reviewed_by: string;
          target_snapshot: Json;
          time_summary?: Json;
          unassessed_facts?: Json;
        };
        Update: {
          commercial_readiness?: Database["public"]["Enums"]["work_handover_commercial_readiness_state"];
          content_hash?: string;
          created_at?: string;
          gate_fingerprint?: string;
          gate_snapshot?: Json;
          id?: string;
          material_summary?: Json;
          organization_id?: string;
          overridden_gates?: Json;
          override_reason?: string | null;
          package_document_id?: string;
          package_id?: string;
          previous_release_id?: string | null;
          release_number?: number;
          renderer_version?: string;
          request_id?: string;
          responsibility_snapshot?: Json;
          reviewed_at?: string;
          reviewed_by?: string;
          target_snapshot?: Json;
          time_summary?: Json;
          unassessed_facts?: Json;
        };
        Relationships: [
          {
            foreignKeyName: "work_handover_releases_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_handover_releases_package_document_id_fkey";
            columns: ["package_document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_handover_releases_package_document_id_fkey";
            columns: ["package_document_id"];
            isOneToOne: false;
            referencedRelation: "ordinary_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_handover_releases_package_fkey";
            columns: ["package_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_handover_packages";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_handover_releases_previous_fkey";
            columns: ["previous_release_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "work_handover_releases";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      work_leads: {
        Row: {
          created_at: string;
          employee_record_id: string;
          ended_at: string | null;
          ended_by: string | null;
          id: string;
          job_id: string | null;
          organization_id: string;
          project_id: string | null;
          started_at: string;
          started_by: string | null;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          employee_record_id: string;
          ended_at?: string | null;
          ended_by?: string | null;
          id?: string;
          job_id?: string | null;
          organization_id: string;
          project_id?: string | null;
          started_at?: string;
          started_by?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          employee_record_id?: string;
          ended_at?: string | null;
          ended_by?: string | null;
          id?: string;
          job_id?: string | null;
          organization_id?: string;
          project_id?: string | null;
          started_at?: string;
          started_by?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "work_leads_employee_fk";
            columns: ["employee_record_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_leads_job_fk";
            columns: ["job_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "work_leads_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_leads_project_fk";
            columns: ["project_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      work_request_entries: {
        Row: {
          attempt_key: string;
          created_at: string;
          created_by: string | null;
          details: string | null;
          id: string;
          job_id: string | null;
          organization_id: string;
          project_id: string | null;
          request_id: string;
          service_case_id: string | null;
          summary: string;
        };
        Insert: {
          attempt_key: string;
          created_at?: string;
          created_by?: string | null;
          details?: string | null;
          id?: string;
          job_id?: string | null;
          organization_id: string;
          project_id?: string | null;
          request_id: string;
          service_case_id?: string | null;
          summary: string;
        };
        Update: {
          attempt_key?: string;
          created_at?: string;
          created_by?: string | null;
          details?: string | null;
          id?: string;
          job_id?: string | null;
          organization_id?: string;
          project_id?: string | null;
          request_id?: string;
          service_case_id?: string | null;
          summary?: string;
        };
        Relationships: [
          {
            foreignKeyName: "work_request_entries_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_request_entries_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_request_entries_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_request_entries_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_request_entries_request_id_fkey";
            columns: ["request_id"];
            isOneToOne: true;
            referencedRelation: "client_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_request_entries_service_case_id_organization_id_fkey";
            columns: ["service_case_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "service_cases";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      work_schedules: {
        Row: {
          created_at: string;
          created_by: string | null;
          employee_record_id: string;
          friday_minutes: number;
          id: string;
          monday_minutes: number;
          note: string | null;
          organization_id: string;
          saturday_minutes: number;
          sunday_minutes: number;
          thursday_minutes: number;
          tuesday_minutes: number;
          updated_at: string;
          valid_from: string;
          wednesday_minutes: number;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          employee_record_id: string;
          friday_minutes?: number;
          id?: string;
          monday_minutes?: number;
          note?: string | null;
          organization_id: string;
          saturday_minutes?: number;
          sunday_minutes?: number;
          thursday_minutes?: number;
          tuesday_minutes?: number;
          updated_at?: string;
          valid_from: string;
          wednesday_minutes?: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          employee_record_id?: string;
          friday_minutes?: number;
          id?: string;
          monday_minutes?: number;
          note?: string | null;
          organization_id?: string;
          saturday_minutes?: number;
          sunday_minutes?: number;
          thursday_minutes?: number;
          tuesday_minutes?: number;
          updated_at?: string;
          valid_from?: string;
          wednesday_minutes?: number;
        };
        Relationships: [
          {
            foreignKeyName: "work_schedules_employee_record_id_fkey";
            columns: ["employee_record_id"];
            isOneToOne: false;
            referencedRelation: "employee_records";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_schedules_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      work_template_applications: {
        Row: {
          applied_at: string;
          applied_by: string | null;
          id: string;
          idempotency_key: string;
          job_id: string | null;
          organization_id: string;
          project_id: string | null;
          template_id: string;
          template_version_id: string;
        };
        Insert: {
          applied_at?: string;
          applied_by?: string | null;
          id?: string;
          idempotency_key: string;
          job_id?: string | null;
          organization_id: string;
          project_id?: string | null;
          template_id: string;
          template_version_id: string;
        };
        Update: {
          applied_at?: string;
          applied_by?: string | null;
          id?: string;
          idempotency_key?: string;
          job_id?: string | null;
          organization_id?: string;
          project_id?: string | null;
          template_id?: string;
          template_version_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "work_template_applications_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_template_applications_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_template_applications_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_template_applications_template_id_fkey";
            columns: ["template_id"];
            isOneToOne: false;
            referencedRelation: "work_templates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_template_applications_template_version_id_fkey";
            columns: ["template_version_id"];
            isOneToOne: false;
            referencedRelation: "work_template_versions";
            referencedColumns: ["id"];
          },
        ];
      };
      work_template_capability_requirements: {
        Row: {
          capability_id: string;
          created_at: string;
          created_by: string | null;
          id: string;
          organization_id: string;
          require_confirmation: boolean;
          sort_order: number;
          updated_at: string;
          version_id: string;
        };
        Insert: {
          capability_id: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          organization_id: string;
          require_confirmation?: boolean;
          sort_order: number;
          updated_at?: string;
          version_id: string;
        };
        Update: {
          capability_id?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          organization_id?: string;
          require_confirmation?: boolean;
          sort_order?: number;
          updated_at?: string;
          version_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "work_template_capability_requirements_capability_id_fkey";
            columns: ["capability_id"];
            isOneToOne: false;
            referencedRelation: "organization_capabilities";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_template_capability_requirements_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_template_capability_requirements_version_id_fkey";
            columns: ["version_id"];
            isOneToOne: false;
            referencedRelation: "work_template_versions";
            referencedColumns: ["id"];
          },
        ];
      };
      work_template_events: {
        Row: {
          actor_id: string | null;
          application_id: string | null;
          created_at: string;
          event_payload: Json;
          event_type: string;
          id: string;
          organization_id: string;
          template_id: string;
          template_version_id: string | null;
        };
        Insert: {
          actor_id?: string | null;
          application_id?: string | null;
          created_at?: string;
          event_payload?: Json;
          event_type: string;
          id?: string;
          organization_id: string;
          template_id: string;
          template_version_id?: string | null;
        };
        Update: {
          actor_id?: string | null;
          application_id?: string | null;
          created_at?: string;
          event_payload?: Json;
          event_type?: string;
          id?: string;
          organization_id?: string;
          template_id?: string;
          template_version_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "work_template_events_application_id_fkey";
            columns: ["application_id"];
            isOneToOne: false;
            referencedRelation: "work_template_applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_template_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_template_events_template_id_fkey";
            columns: ["template_id"];
            isOneToOne: false;
            referencedRelation: "work_templates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_template_events_template_version_id_fkey";
            columns: ["template_version_id"];
            isOneToOne: false;
            referencedRelation: "work_template_versions";
            referencedColumns: ["id"];
          },
        ];
      };
      work_template_item_dependencies: {
        Row: {
          created_at: string;
          created_by: string | null;
          dependent_item_id: string;
          id: string;
          organization_id: string;
          predecessor_item_id: string;
          version_id: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          dependent_item_id: string;
          id?: string;
          organization_id: string;
          predecessor_item_id: string;
          version_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          dependent_item_id?: string;
          id?: string;
          organization_id?: string;
          predecessor_item_id?: string;
          version_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "work_template_item_dependencies_dependent_item_id_fkey";
            columns: ["dependent_item_id"];
            isOneToOne: false;
            referencedRelation: "work_template_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_template_item_dependencies_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_template_item_dependencies_predecessor_item_id_fkey";
            columns: ["predecessor_item_id"];
            isOneToOne: false;
            referencedRelation: "work_template_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_template_item_dependencies_version_id_fkey";
            columns: ["version_id"];
            isOneToOne: false;
            referencedRelation: "work_template_versions";
            referencedColumns: ["id"];
          },
        ];
      };
      work_template_item_evidence_requirements: {
        Row: {
          created_at: string;
          created_by: string | null;
          description: string;
          document_category: string;
          id: string;
          organization_id: string;
          sort_order: number;
          template_item_id: string;
          updated_at: string;
          version_id: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          description: string;
          document_category: string;
          id?: string;
          organization_id: string;
          sort_order: number;
          template_item_id: string;
          updated_at?: string;
          version_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          description?: string;
          document_category?: string;
          id?: string;
          organization_id?: string;
          sort_order?: number;
          template_item_id?: string;
          updated_at?: string;
          version_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "work_template_item_evidence_requirements_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_template_item_evidence_requirements_template_item_id_fkey";
            columns: ["template_item_id"];
            isOneToOne: false;
            referencedRelation: "work_template_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_template_item_evidence_requirements_version_id_fkey";
            columns: ["version_id"];
            isOneToOne: false;
            referencedRelation: "work_template_versions";
            referencedColumns: ["id"];
          },
        ];
      };
      work_template_items: {
        Row: {
          content: string;
          copied_from_item_id: string | null;
          created_at: string;
          created_by: string | null;
          group_label: string | null;
          id: string;
          item_kind: string;
          notes: string | null;
          organization_id: string;
          requirement_state: string;
          sort_order: number;
          updated_at: string;
          version_id: string;
        };
        Insert: {
          content: string;
          copied_from_item_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          group_label?: string | null;
          id?: string;
          item_kind: string;
          notes?: string | null;
          organization_id: string;
          requirement_state: string;
          sort_order: number;
          updated_at?: string;
          version_id: string;
        };
        Update: {
          content?: string;
          copied_from_item_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          group_label?: string | null;
          id?: string;
          item_kind?: string;
          notes?: string | null;
          organization_id?: string;
          requirement_state?: string;
          sort_order?: number;
          updated_at?: string;
          version_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "work_template_items_copied_from_item_id_fkey";
            columns: ["copied_from_item_id"];
            isOneToOne: false;
            referencedRelation: "work_template_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_template_items_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_template_items_version_id_fkey";
            columns: ["version_id"];
            isOneToOne: false;
            referencedRelation: "work_template_versions";
            referencedColumns: ["id"];
          },
        ];
      };
      work_template_material_lines: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          is_billable: boolean;
          item_id: string;
          notes: string | null;
          organization_id: string;
          planned_quantity: number;
          preferred_location_id: string | null;
          sort_order: number;
          updated_at: string;
          version_id: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_billable?: boolean;
          item_id: string;
          notes?: string | null;
          organization_id: string;
          planned_quantity: number;
          preferred_location_id?: string | null;
          sort_order: number;
          updated_at?: string;
          version_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_billable?: boolean;
          item_id?: string;
          notes?: string | null;
          organization_id?: string;
          planned_quantity?: number;
          preferred_location_id?: string | null;
          sort_order?: number;
          updated_at?: string;
          version_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "work_template_material_lines_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_template_material_lines_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_template_material_lines_preferred_location_id_fkey";
            columns: ["preferred_location_id"];
            isOneToOne: false;
            referencedRelation: "inventory_locations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_template_material_lines_version_id_fkey";
            columns: ["version_id"];
            isOneToOne: false;
            referencedRelation: "work_template_versions";
            referencedColumns: ["id"];
          },
        ];
      };
      work_template_versions: {
        Row: {
          created_at: string;
          created_by: string | null;
          description: string | null;
          id: string;
          name: string;
          organization_id: string;
          published_at: string | null;
          published_by: string | null;
          status: string;
          template_id: string;
          updated_at: string;
          version_number: number;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          id?: string;
          name: string;
          organization_id: string;
          published_at?: string | null;
          published_by?: string | null;
          status?: string;
          template_id: string;
          updated_at?: string;
          version_number: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          id?: string;
          name?: string;
          organization_id?: string;
          published_at?: string | null;
          published_by?: string | null;
          status?: string;
          template_id?: string;
          updated_at?: string;
          version_number?: number;
        };
        Relationships: [
          {
            foreignKeyName: "work_template_versions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_template_versions_template_id_fkey";
            columns: ["template_id"];
            isOneToOne: false;
            referencedRelation: "work_templates";
            referencedColumns: ["id"];
          },
        ];
      };
      work_templates: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          created_by: string | null;
          current_published_version_id: string | null;
          draft_version_id: string | null;
          id: string;
          organization_id: string;
          target_type: string;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          current_published_version_id?: string | null;
          draft_version_id?: string | null;
          id?: string;
          organization_id: string;
          target_type: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          current_published_version_id?: string | null;
          draft_version_id?: string | null;
          id?: string;
          organization_id?: string;
          target_type?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "work_templates_current_published_version_id_fkey";
            columns: ["current_published_version_id"];
            isOneToOne: false;
            referencedRelation: "work_template_versions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_templates_draft_version_id_fkey";
            columns: ["draft_version_id"];
            isOneToOne: false;
            referencedRelation: "work_template_versions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_templates_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      ordinary_documents: {
        Row: {
          category: string | null;
          copied_from_document_id: string | null;
          created_at: string | null;
          current_version_number: number | null;
          delete_reason: string | null;
          deleted_at: string | null;
          deleted_by: string | null;
          display_name: string | null;
          document_date: string | null;
          filed_at: string | null;
          filed_by: string | null;
          folder_id: string | null;
          id: string | null;
          metadata: Json | null;
          mime_type: string | null;
          organization_id: string | null;
          original_file_name: string | null;
          retention_class:
            | Database["public"]["Enums"]["document_retention_class"]
            | null;
          retention_ends_on: string | null;
          size_bytes: number | null;
          source_reference: string | null;
          source_system: string | null;
          storage_bucket: string | null;
          storage_path: string | null;
          updated_at: string | null;
          uploaded_by: string | null;
        };
        Insert: {
          category?: string | null;
          copied_from_document_id?: string | null;
          created_at?: string | null;
          current_version_number?: number | null;
          delete_reason?: string | null;
          deleted_at?: string | null;
          deleted_by?: string | null;
          display_name?: string | null;
          document_date?: string | null;
          filed_at?: string | null;
          filed_by?: string | null;
          folder_id?: string | null;
          id?: string | null;
          metadata?: Json | null;
          mime_type?: string | null;
          organization_id?: string | null;
          original_file_name?: string | null;
          retention_class?:
            | Database["public"]["Enums"]["document_retention_class"]
            | null;
          retention_ends_on?: string | null;
          size_bytes?: number | null;
          source_reference?: string | null;
          source_system?: string | null;
          storage_bucket?: string | null;
          storage_path?: string | null;
          updated_at?: string | null;
          uploaded_by?: string | null;
        };
        Update: {
          category?: string | null;
          copied_from_document_id?: string | null;
          created_at?: string | null;
          current_version_number?: number | null;
          delete_reason?: string | null;
          deleted_at?: string | null;
          deleted_by?: string | null;
          display_name?: string | null;
          document_date?: string | null;
          filed_at?: string | null;
          filed_by?: string | null;
          folder_id?: string | null;
          id?: string | null;
          metadata?: Json | null;
          mime_type?: string | null;
          organization_id?: string | null;
          original_file_name?: string | null;
          retention_class?:
            | Database["public"]["Enums"]["document_retention_class"]
            | null;
          retention_ends_on?: string | null;
          size_bytes?: number | null;
          source_reference?: string | null;
          source_system?: string | null;
          storage_bucket?: string | null;
          storage_path?: string | null;
          updated_at?: string | null;
          uploaded_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "documents_copied_from_document_id_fkey";
            columns: ["copied_from_document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "documents_copied_from_document_id_fkey";
            columns: ["copied_from_document_id"];
            isOneToOne: false;
            referencedRelation: "ordinary_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "documents_deleted_by_fkey";
            columns: ["deleted_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "documents_filed_by_fkey";
            columns: ["filed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "documents_folder_id_fkey";
            columns: ["folder_id"];
            isOneToOne: false;
            referencedRelation: "document_folders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "documents_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "documents_uploaded_by_fkey";
            columns: ["uploaded_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Functions: {
      abandon_supplier_catalog_import: {
        Args: {
          p_actor_id: string;
          p_import_id: string;
          p_organization_id: string;
        };
        Returns: undefined;
      };
      accept_offer: {
        Args: {
          p_accepted_by_name: string;
          p_accepted_on: string;
          p_actor_id: string;
          p_attempt_key: string;
          p_channel: string;
          p_chosen_options: string[];
          p_expected_version: number;
          p_note: string;
          p_offer_id: string;
          p_organization_id: string;
          p_revision: number;
          p_totals: Json;
        };
        Returns: Json;
      };
      accept_offer_with_document: {
        Args: {
          p_accepted_by_name: string;
          p_accepted_on: string;
          p_actor_id: string;
          p_attempt_key: string;
          p_channel: string;
          p_chosen_options: string[];
          p_document: Json;
          p_expected_version: number;
          p_note: string;
          p_offer_id: string;
          p_organization_id: string;
          p_revision: number;
          p_totals: Json;
        };
        Returns: Json;
      };
      accept_offer_with_document_and_skonto_choice: {
        Args: {
          p_accepted_by_name: string;
          p_accepted_on: string;
          p_actor_id: string;
          p_attempt_key: string;
          p_channel: string;
          p_chosen_options: string[];
          p_document: Json;
          p_expected_version: number;
          p_note: string;
          p_offer_id: string;
          p_organization_id: string;
          p_revision: number;
          p_skonto_choice: Json;
          p_totals: Json;
        };
        Returns: Json;
      };
      accept_offer_with_skonto_choice: {
        Args: {
          p_accepted_by_name: string;
          p_accepted_on: string;
          p_actor_id: string;
          p_attempt_key: string;
          p_channel: string;
          p_chosen_options: string[];
          p_expected_version: number;
          p_note: string;
          p_offer_id: string;
          p_organization_id: string;
          p_revision: number;
          p_skonto_choice: Json;
          p_totals: Json;
        };
        Returns: Json;
      };
      accept_site_access_proposal: {
        Args: {
          p_actor_id: string;
          p_contact_id?: string;
          p_organization_id: string;
          p_proposal_id: string;
          p_reviewed_access_notes: string;
          p_reviewed_contact_name?: string;
          p_reviewed_contact_note?: string;
          p_reviewed_contact_phone?: string;
          p_revision: number;
        };
        Returns: {
          access_notes: string | null;
          applied_access_notes: boolean;
          applied_contact_id: string | null;
          client_id: string;
          contact_name: string | null;
          contact_note: string | null;
          contact_phone: string | null;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          id: string;
          job_id: string;
          organization_id: string;
          proposed_at: string;
          proposed_by: string | null;
          rejection_reason: string | null;
          revision: number;
          site_id: string;
          status: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "site_access_proposals";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      acknowledge_personnel_item: {
        Args: {
          p_acknowledgement_kind: Database["public"]["Enums"]["personnel_acknowledgement_kind"];
          p_actor_id: string;
          p_document_version_number: number;
          p_operation_id: string;
          p_organization_id: string;
          p_personnel_document_id: string;
          p_request_hash: string;
          p_requirement_id: string;
          p_requirement_version: number;
          p_statement: string;
        };
        Returns: string;
      };
      acknowledge_personnel_item_review_base: {
        Args: {
          p_acknowledgement_kind: Database["public"]["Enums"]["personnel_acknowledgement_kind"];
          p_actor_id: string;
          p_document_version_number: number;
          p_operation_id: string;
          p_organization_id: string;
          p_personnel_document_id: string;
          p_request_hash: string;
          p_requirement_id: string;
          p_requirement_version: number;
          p_statement: string;
        };
        Returns: string;
      };
      acknowledge_planning_dispatch: {
        Args: {
          p_actor_id: string;
          p_dispatch_id: string;
          p_expected_revision_number: number;
          p_organization_id: string;
        };
        Returns: string;
      };
      add_employee_capability: {
        Args: {
          p_actor_id: string;
          p_capability_id: string;
          p_confirmation_status: string;
          p_employee_record_id: string;
          p_evidence_state: string;
          p_issuer: string;
          p_operational_note: string;
          p_organization_id: string;
          p_renewal_due_date: string;
          p_supersedes_id: string;
          p_valid_from: string;
          p_valid_until: string;
        };
        Returns: string;
      };
      add_employment_condition: {
        Args: {
          p_actor_id: string;
          p_employment_type: string;
          p_note: string;
          p_organization_id: string;
          p_record_id: string;
          p_vacation_days_per_year: number;
          p_valid_from: string;
          p_weekly_hours: number;
        };
        Returns: string;
      };
      add_inventory_item_price: {
        Args: {
          p_actor_id: string;
          p_amount_cents: number;
          p_item_id: string;
          p_kind: string;
          p_organization_id: string;
          p_price_quantity: number;
          p_unit: string;
          p_valid_from: string;
        };
        Returns: string;
      };
      add_leistung_price: {
        Args: {
          p_actor_id: string;
          p_cost_rate_cents: number;
          p_leistung_id: string;
          p_organization_id: string;
          p_sale_price_cents: number;
          p_valid_from: string;
        };
        Returns: string;
      };
      add_team_membership: {
        Args: {
          p_actor_id: string;
          p_employee_record_id: string;
          p_organization_id: string;
          p_team_id: string;
          p_valid_from: string;
          p_valid_until: string;
        };
        Returns: undefined;
      };
      add_work_schedule: {
        Args: {
          p_actor_id: string;
          p_day_minutes: number[];
          p_note: string;
          p_organization_id: string;
          p_record_id: string;
          p_valid_from: string;
        };
        Returns: string;
      };
      adopt_supplier_catalog_article: {
        Args: {
          p_actor_id: string;
          p_catalog_article_id: string;
          p_organization_id: string;
        };
        Returns: Json;
      };
      agree_order_extra_time_and_material: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_expected_version: number;
          p_extra_id: string;
          p_organization_id: string;
          p_pricing: Json;
        };
        Returns: Json;
      };
      append_ai_thread_item: {
        Args: {
          p_body: Json;
          p_idempotency_key: string;
          p_kind: Database["public"]["Enums"]["ai_thread_item_kind"];
          p_organization_id: string;
          p_status: Database["public"]["Enums"]["ai_thread_item_status"];
          p_thread_id: string;
          p_user_id: string;
        };
        Returns: {
          item_id: string;
          item_sequence: number;
        }[];
      };
      apply_problem_report_retention: {
        Args: { p_organization_id: string; p_report_id: string };
        Returns: string;
      };
      apply_responsibility_configuration: {
        Args: {
          p_actor_id: string;
          p_employee_record_ids: string[];
          p_expected_configuration_id: string;
          p_mode: Database["public"]["Enums"]["responsibility_configuration_mode"];
          p_organization_id: string;
          p_responsibility: Database["public"]["Enums"]["organization_responsibility"];
        };
        Returns: string;
      };
      apply_work_template: {
        Args: {
          p_actor_id: string;
          p_allow_additional?: boolean;
          p_assessed_for_date?: string;
          p_coverage_fingerprint?: string;
          p_coverage_snapshot?: Json;
          p_idempotency_key: string;
          p_job_id?: string;
          p_organization_id: string;
          p_override_reason?: string;
          p_project_id?: string;
          p_requirements_snapshot?: Json;
          p_selected_employee_record_ids?: string[];
          p_selected_user_ids?: string[];
          p_team_source_id?: string;
          p_template_version_id: string;
        };
        Returns: Json;
      };
      apply_work_template_unserialized: {
        Args: {
          p_actor_id: string;
          p_allow_additional?: boolean;
          p_assessed_for_date?: string;
          p_coverage_fingerprint?: string;
          p_coverage_snapshot?: Json;
          p_idempotency_key: string;
          p_job_id?: string;
          p_organization_id: string;
          p_override_reason?: string;
          p_project_id?: string;
          p_requirements_snapshot?: Json;
          p_selected_employee_record_ids?: string[];
          p_selected_user_ids?: string[];
          p_team_source_id?: string;
          p_template_version_id: string;
        };
        Returns: Json;
      };
      approve_organization_join_request: {
        Args: {
          p_approver_id: string;
          p_organization_id: string;
          p_request_id: string;
        };
        Returns: string;
      };
      assign_client_site_role: {
        Args: {
          p_actor_id: string;
          p_holder_client_id: string;
          p_organization_id: string;
          p_replaced_role_id?: string;
          p_role: string;
          p_site_id: string;
          p_starts_on?: string;
        };
        Returns: {
          client_id: string;
          created_at: string;
          created_by: string | null;
          ended_by: string | null;
          ends_on: string | null;
          holder_client_id: string;
          id: string;
          organization_id: string;
          role: string;
          site_id: string;
          starts_on: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "client_site_roles";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      assign_time_account_policy: {
        Args: {
          p_actor_id: string;
          p_employee_record_id: string;
          p_operation_id: string;
          p_organization_id: string;
          p_policy_id: string;
          p_reason: string;
          p_request_hash: string;
          p_valid_from: string;
          p_valid_until: string;
        };
        Returns: string;
      };
      attach_client_request_to_work: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_job_id: string;
          p_organization_id: string;
          p_project_id: string;
          p_request_id: string;
          p_service_case_id: string;
        };
        Returns: {
          attempt_key: string;
          created_at: string;
          created_by: string | null;
          details: string | null;
          id: string;
          job_id: string | null;
          organization_id: string;
          project_id: string | null;
          request_id: string;
          service_case_id: string | null;
          summary: string;
        };
        SetofOptions: {
          from: "*";
          to: "work_request_entries";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      attach_work_artifact_draft: {
        Args: {
          p_actor_id: string;
          p_artifact_id: string;
          p_captured_at: string;
          p_content: Json;
          p_job_id: string;
          p_kind: Database["public"]["Enums"]["work_artifact_kind"];
          p_operation_id: string;
          p_organization_id: string;
          p_photos: Json;
          p_recorded_at: string;
          p_request_hash: string;
          p_revision_id: string;
          p_sent_at: string;
          p_title: string;
          p_visibility: Database["public"]["Enums"]["work_artifact_visibility"];
        };
        Returns: Json;
      };
      batch_reschedule_planning_occurrences: {
        Args: {
          p_actor_id: string;
          p_capacity_fingerprint: string;
          p_capacity_snapshot: Json;
          p_items: Json;
          p_organization_id: string;
          p_override_reason?: string;
          p_qualification_fingerprint: string;
          p_qualification_snapshot: Json;
          p_reason: string;
          p_request_id: string;
        };
        Returns: string[];
      };
      begin_werkflow_checkout: {
        Args: {
          p_closed_session_id?: string;
          p_linked: boolean;
          p_organization_id: string;
          p_stripe_customer_id: string;
          p_user_id: string;
        };
        Returns: Record<string, unknown>;
      };
      berlin_day_end_or_now: { Args: { p_day: string }; Returns: string };
      book_goods_receipt: {
        Args: {
          p_actor_id: string;
          p_delivered_at?: string;
          p_delivery_note_number?: string;
          p_expected_received_lines: Json;
          p_kommission?: string;
          p_lines: Json;
          p_operation_id: string;
          p_order_id: string;
          p_organization_id: string;
          p_source_id?: string;
          p_source_kind?: string;
        };
        Returns: string;
      };
      book_inventory_import: {
        Args: {
          p_actor_id: string;
          p_import_batch_id: string;
          p_organization_id: string;
        };
        Returns: Json;
      };
      book_inventory_stock_count: {
        Args: {
          p_actor_id: string;
          p_organization_id: string;
          p_revision: number;
          p_stock_count_id: string;
        };
        Returns: Json;
      };
      cancel_ai_turn: {
        Args: {
          p_command_id: string;
          p_organization_id: string;
          p_thread_id: string;
          p_user_id: string;
        };
        Returns: {
          text_length: number;
          verdict: string;
        }[];
      };
      cancel_approved_vacation_request: {
        Args: {
          p_actor_id: string;
          p_organization_id: string;
          p_reason: string;
          p_request_id: string;
        };
        Returns: {
          approved_days_by_year: Json | null;
          cancellation_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          comment: string | null;
          created_at: string;
          day_portion: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_comment: string | null;
          employee_record_id: string;
          end_date: string;
          id: string;
          organization_id: string;
          requested_by: string | null;
          start_date: string;
          status: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "vacation_requests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      cancel_invoice: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_correct: boolean;
          p_expected_issue_date: string;
          p_expected_number: string;
          p_invoice_id: string;
          p_organization_id: string;
          p_original_content_hash?: string;
          p_original_document_id?: string;
          p_original_file_name?: string;
          p_original_size_bytes?: number;
          p_original_storage_path?: string;
          p_reason: string;
        };
        Returns: Json;
      };
      cancel_planning_dispatch: {
        Args: {
          p_actor_id: string;
          p_dispatch_id: string;
          p_organization_id: string;
          p_reason: string;
        };
        Returns: undefined;
      };
      cancel_purchase_order: {
        Args: {
          p_actor_id: string;
          p_order_id: string;
          p_organization_id: string;
        };
        Returns: string;
      };
      cancel_sickness_report: {
        Args: {
          p_actor_id: string;
          p_organization_id: string;
          p_reason: string;
          p_report_id: string;
        };
        Returns: {
          absence_type: string;
          cancellation_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          created_at: string;
          day_portion: string;
          employee_record_id: string;
          end_date: string | null;
          evidence_required: boolean;
          evidence_status: string;
          id: string;
          organization_id: string;
          reported_by: string | null;
          start_date: string;
          status: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "sickness_reports";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      challenge_planning_dispatch: {
        Args: {
          p_actor_id: string;
          p_dispatch_id: string;
          p_expected_revision_number: number;
          p_organization_id: string;
          p_reason: string;
        };
        Returns: string;
      };
      change_on_call_shift: {
        Args: {
          p_actor_id: string;
          p_confirm_overlap: boolean;
          p_ends_at: string;
          p_expected_version: number;
          p_handover_note: string;
          p_label: string;
          p_member_ids: string[];
          p_organization_id: string;
          p_shift_id: string;
          p_starts_at: string;
        };
        Returns: Json;
      };
      check_user_exists_by_email: {
        Args: { p_email: string };
        Returns: {
          user_exists: boolean;
          user_id: string;
        }[];
      };
      claim_organization_export_part_build: {
        Args: {
          p_actor_id: string;
          p_organization_id: string;
          p_part_id: string;
        };
        Returns: Json;
      };
      claim_storage_purge: {
        Args: { p_limit: number };
        Returns: {
          id: string;
          organization_id: string;
          storage_path: string;
        }[];
      };
      claim_werkflow_billing_mail: {
        Args: {
          p_kind: string;
          p_organization_id: string;
          p_recipient: string;
          p_stripe_object_id: string;
        };
        Returns: string;
      };
      claim_werkflow_billing_signal: {
        Args: {
          p_event_type: string;
          p_stripe_created_at: string;
          p_stripe_event_id: string;
        };
        Returns: {
          attempt: number;
          result: string;
        }[];
      };
      clear_project_execution_override: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_organization_id: string;
          p_project_id: string;
          p_reason: string;
        };
        Returns: number;
      };
      close_client_request: {
        Args: {
          p_actor_id: string;
          p_note: string;
          p_organization_id: string;
          p_reason: Database["public"]["Enums"]["request_close_reason"];
          p_request_id: string;
        };
        Returns: {
          assigned_to: string | null;
          attempt_key: string | null;
          callback_due_at: string | null;
          caller_address: string | null;
          caller_email: string | null;
          caller_name: string | null;
          caller_phone: string | null;
          category: Database["public"]["Enums"]["request_category"];
          client_id: string | null;
          closed_at: string | null;
          closed_by: string | null;
          closed_note: string | null;
          closed_reason:
            | Database["public"]["Enums"]["request_close_reason"]
            | null;
          contact_id: string | null;
          converted_at: string | null;
          converted_by: string | null;
          converted_job_id: string | null;
          converted_offer_id: string | null;
          converted_project_id: string | null;
          created_at: string;
          created_by: string | null;
          details: string | null;
          equipment_id: string | null;
          id: string;
          organization_id: string;
          received_at: string;
          request_number: string | null;
          site_id: string | null;
          source: Database["public"]["Enums"]["request_source"];
          status: Database["public"]["Enums"]["request_status"];
          summary: string;
          updated_at: string;
          urgency: Database["public"]["Enums"]["request_urgency"];
        };
        SetofOptions: {
          from: "*";
          to: "client_requests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      close_offer: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_expected_version: number;
          p_offer_id: string;
          p_organization_id: string;
          p_outcome: string;
          p_reason: string;
        };
        Returns: Json;
      };
      close_time_period: {
        Args: {
          p_actor_id: string;
          p_operation_id: string;
          p_organization_id: string;
          p_period_id: string;
          p_request_hash: string;
        };
        Returns: string;
      };
      close_time_period_p1_23_base: {
        Args: {
          p_actor_id: string;
          p_operation_id: string;
          p_organization_id: string;
          p_period_id: string;
          p_request_hash: string;
        };
        Returns: string;
      };
      close_time_session_for_member_removal: {
        Args: {
          p_actor_id: string;
          p_operation_id: string;
          p_organization_id: string;
          p_target_user_id: string;
        };
        Returns: boolean;
      };
      complete_maintenance_due_work: {
        Args: {
          p_actor_id: string;
          p_completed_on: string;
          p_expected_version: number;
          p_idempotency_key: string;
          p_maintenance_due_work_id: string;
          p_organization_id: string;
          p_reason: string;
          p_scope_outcome: Database["public"]["Enums"]["maintenance_scope_outcome"];
          p_work_artifact_revision_ids: string[];
        };
        Returns: {
          completed_on: string | null;
          created_at: string;
          created_by: string;
          due_date: string;
          exception_reason: string | null;
          id: string;
          job_id: string | null;
          maintenance_plan_id: string;
          maintenance_plan_revision_id: string;
          next_due_date: string | null;
          organization_id: string;
          original_due_date: string;
          planning_occurrence_id: string | null;
          return_for_due_work_id: string | null;
          scope_outcome:
            | Database["public"]["Enums"]["maintenance_scope_outcome"]
            | null;
          status: Database["public"]["Enums"]["maintenance_due_status"];
          updated_at: string;
          updated_by: string;
          version: number;
          window_end_date: string;
          window_start_date: string;
        };
        SetofOptions: {
          from: "*";
          to: "maintenance_due_work";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      complete_maintenance_visit: {
        Args: {
          p_actor_id: string;
          p_completed_on: string;
          p_defects: string[];
          p_expected_version: number;
          p_idempotency_key: string;
          p_maintenance_due_work_id: string;
          p_next_action: Database["public"]["Enums"]["maintenance_next_action"];
          p_next_action_note: string;
          p_next_action_owner_id: string;
          p_next_action_target_date: string;
          p_organization_id: string;
          p_reason: string;
          p_scope_outcome: Database["public"]["Enums"]["maintenance_scope_outcome"];
          p_work_artifact_revision_ids: string[];
        };
        Returns: {
          completed_on: string | null;
          created_at: string;
          created_by: string;
          due_date: string;
          exception_reason: string | null;
          id: string;
          job_id: string | null;
          maintenance_plan_id: string;
          maintenance_plan_revision_id: string;
          next_due_date: string | null;
          organization_id: string;
          original_due_date: string;
          planning_occurrence_id: string | null;
          return_for_due_work_id: string | null;
          scope_outcome:
            | Database["public"]["Enums"]["maintenance_scope_outcome"]
            | null;
          status: Database["public"]["Enums"]["maintenance_due_status"];
          updated_at: string;
          updated_by: string;
          version: number;
          window_end_date: string;
          window_start_date: string;
        };
        SetofOptions: {
          from: "*";
          to: "maintenance_due_work";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      complete_organization_export_part: {
        Args: {
          p_actor_id: string;
          p_archive_bytes: number;
          p_organization_id: string;
          p_part_id: string;
        };
        Returns: undefined;
      };
      complete_storage_purge: { Args: { p_ids: string[] }; Returns: undefined };
      confirm_payroll_mapping_version: {
        Args: {
          p_actor_id: string;
          p_code_mappings: Json;
          p_employee_mappings: Json;
          p_expected_version: number;
          p_operation_id: string;
          p_organization_id: string;
          p_request_hash: string;
        };
        Returns: string;
      };
      confirm_supplier_catalog_import:
        | {
            Args: {
              p_actor_id: string;
              p_import_id: string;
              p_organization_id: string;
              p_unit_mapping: Json;
            };
            Returns: Json;
          }
        | {
            Args: {
              p_actor_id: string;
              p_import_id: string;
              p_organization_id: string;
              p_price_fingerprint: string;
              p_rebates: Json;
              p_unit_mapping: Json;
            };
            Returns: Json;
          };
      consume_rate_limit: {
        Args: {
          p_action: string;
          p_max_attempts: number;
          p_subject_hash: string;
          p_window_seconds: number;
        };
        Returns: boolean;
      };
      convert_client_request_to_job: {
        Args: {
          p_actor_id: string;
          p_assessed_for_date: string;
          p_attempt_key?: string;
          p_coverage_fingerprint: string;
          p_coverage_snapshot: Json;
          p_job: Json;
          p_organization_id: string;
          p_override_reason: string;
          p_record_assessment: boolean;
          p_request_id: string;
          p_requirements_snapshot: Json;
          p_selected_employee_record_ids: string[];
          p_selected_user_ids: string[];
          p_team_source_id: string;
          p_template_assessment: boolean;
          p_template_version_id: string;
        };
        Returns: {
          actual_completion_date: string | null;
          client_id: string | null;
          contact_id: string | null;
          created_at: string;
          created_by: string;
          description: string | null;
          estimated_duration_minutes: number | null;
          execution_state:
            | Database["public"]["Enums"]["work_execution_state"]
            | null;
          execution_version: number;
          id: string;
          job_number: string | null;
          location: string | null;
          organization_id: string;
          planned_date: string | null;
          planned_time: string | null;
          planned_working_minutes: number | null;
          priority: Database["public"]["Enums"]["job_priority"];
          project_id: string | null;
          site_id: string | null;
          source_number: string | null;
          status: Database["public"]["Enums"]["job_status"];
          title: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "jobs";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      convert_client_request_to_job_with_visit_assessment: {
        Args: {
          p_actor_id: string;
          p_assessed_for_date: string;
          p_attempt_key?: string;
          p_coverage_fingerprint: string;
          p_coverage_snapshot: Json;
          p_job: Json;
          p_organization_id: string;
          p_override_reason: string;
          p_record_assessment: boolean;
          p_request_id: string;
          p_requirements_snapshot: Json;
          p_selected_employee_record_ids: string[];
          p_selected_user_ids: string[];
          p_team_source_id: string;
          p_template_assessment: boolean;
          p_template_version_id: string;
          p_visit_assessment: Json;
        };
        Returns: {
          actual_completion_date: string | null;
          client_id: string | null;
          contact_id: string | null;
          created_at: string;
          created_by: string;
          description: string | null;
          estimated_duration_minutes: number | null;
          execution_state:
            | Database["public"]["Enums"]["work_execution_state"]
            | null;
          execution_version: number;
          id: string;
          job_number: string | null;
          location: string | null;
          organization_id: string;
          planned_date: string | null;
          planned_time: string | null;
          planned_working_minutes: number | null;
          priority: Database["public"]["Enums"]["job_priority"];
          project_id: string | null;
          site_id: string | null;
          source_number: string | null;
          status: Database["public"]["Enums"]["job_status"];
          title: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "jobs";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      convert_client_request_to_offer: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_client_id: string;
          p_contact_id: string;
          p_organization_id: string;
          p_request_id: string;
          p_site_id: string;
          p_title: string;
        };
        Returns: {
          client_id: string;
          closing_text: string;
          contact_id: string | null;
          content_version: number;
          created_at: string;
          created_by: string | null;
          gross_cents: number;
          id: string;
          job_id: string | null;
          net_cents: number;
          offer_number: string;
          opening_text: string;
          organization_id: string;
          owner_user_id: string | null;
          project_id: string | null;
          recipient_client_id: string;
          recipient_is_default: boolean;
          request_id: string | null;
          site_id: string | null;
          skonto_tiers: Json;
          status: string;
          tax_cents: number;
          title: string;
          updated_at: string;
          updated_by: string | null;
          valid_until: string;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "offers";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      convert_client_request_to_project: {
        Args: {
          p_actor_id: string;
          p_attempt_key?: string;
          p_organization_id: string;
          p_project: Json;
          p_request_id: string;
          p_template_version_id: string;
        };
        Returns: {
          client_id: string | null;
          contact_id: string | null;
          created_at: string;
          created_by: string;
          description: string | null;
          execution_override_reason: string | null;
          execution_state_override:
            | Database["public"]["Enums"]["work_execution_state"]
            | null;
          execution_version: number;
          id: string;
          name: string;
          organization_id: string;
          planned_end_date: string | null;
          planned_start_date: string | null;
          project_number: string | null;
          site_id: string | null;
          status_override: Database["public"]["Enums"]["project_status"] | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "projects";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      convert_offer_to_work: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_expected_version: number;
          p_offer_id: string;
          p_organization_id: string;
          p_target: string;
          p_title: string;
        };
        Returns: Json;
      };
      copy_document: {
        Args: {
          p_actor_id: string;
          p_display_name: string;
          p_document_id: string;
          p_folder_id: string;
          p_organization_id: string;
          p_source_document_id: string;
          p_storage_path: string;
        };
        Returns: {
          category: string;
          copied_from_document_id: string | null;
          created_at: string;
          current_version_number: number;
          delete_reason: string | null;
          deleted_at: string | null;
          deleted_by: string | null;
          display_name: string;
          document_date: string;
          filed_at: string | null;
          filed_by: string | null;
          folder_id: string | null;
          id: string;
          metadata: Json;
          mime_type: string | null;
          organization_id: string;
          original_file_name: string;
          retention_class:
            | Database["public"]["Enums"]["document_retention_class"]
            | null;
          retention_ends_on: string | null;
          size_bytes: number;
          source_reference: string | null;
          source_system: string | null;
          storage_bucket: string;
          storage_path: string;
          updated_at: string;
          uploaded_by: string;
        };
        SetofOptions: {
          from: "*";
          to: "documents";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      copy_document_folder: {
        Args: {
          p_actor_id: string;
          p_documents: Json;
          p_folders: Json;
          p_organization_id: string;
          p_source_folder_id: string;
          p_target_parent_folder_id: string;
        };
        Returns: {
          created_at: string;
          created_by: string;
          deleted_at: string | null;
          id: string;
          name: string;
          organization_id: string;
          parent_folder_id: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "document_folders";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      correct_installed_equipment_terminal_action: {
        Args: {
          p_actor_id: string;
          p_corrects_event_id: string;
          p_effective_at: string;
          p_equipment_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
          p_organization_id: string;
          p_reason: string;
        };
        Returns: {
          archive_reason: string | null;
          archived_at: string | null;
          archived_by: string | null;
          category: Database["public"]["Enums"]["installed_equipment_category"];
          client_id: string;
          commissioning_date: string | null;
          created_at: string;
          created_by: string;
          equipment_number: string;
          id: string;
          installation_date: string | null;
          location_detail: string | null;
          manufacturer: string | null;
          model: string | null;
          name: string;
          organization_id: string;
          parent_equipment_id: string | null;
          predecessor_equipment_id: string | null;
          site_id: string;
          source_number: string | null;
          state: Database["public"]["Enums"]["installed_equipment_state"];
          subtype:
            | Database["public"]["Enums"]["installed_equipment_subtype"]
            | null;
          technical_notes: string | null;
          updated_at: string;
          updated_by: string;
          version: number;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
          warranty_basis: string | null;
          warranty_end_date: string | null;
          warranty_provider: string | null;
          warranty_start_date: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "installed_equipment";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      correct_sickness_report: {
        Args: {
          p_absence_type: string;
          p_actor_id: string;
          p_day_portion: string;
          p_end_date: string;
          p_organization_id: string;
          p_reason: string;
          p_report_id: string;
          p_start_date: string;
        };
        Returns: {
          absence_type: string;
          cancellation_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          created_at: string;
          day_portion: string;
          employee_record_id: string;
          end_date: string | null;
          evidence_required: boolean;
          evidence_status: string;
          id: string;
          organization_id: string;
          reported_by: string | null;
          start_date: string;
          status: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "sickness_reports";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      correct_time_account_opening_date: {
        Args: {
          p_account_id: string;
          p_actor_id: string;
          p_opened_on: string;
          p_operation_id: string;
          p_organization_id: string;
          p_reason: string;
          p_request_hash: string;
        };
        Returns: string;
      };
      count_berlin_workdays: {
        Args: { p_from: string; p_to: string };
        Returns: number;
      };
      count_overdue_items_at: {
        Args: { p_day: string; p_organization_id: string };
        Returns: Json;
      };
      create_ai_thread: {
        Args: {
          p_organization_id: string;
          p_thread_id: string;
          p_title: string;
          p_user_id: string;
        };
        Returns: string;
      };
      create_capability_definition: {
        Args: {
          p_actor_id: string;
          p_description: string;
          p_kind: string;
          p_name: string;
          p_organization_id: string;
          p_warning_days: number;
        };
        Returns: string;
      };
      create_client_follow_up: {
        Args: {
          p_actor_id: string;
          p_client_id: string;
          p_due_at: string;
          p_note: string;
          p_organization_id: string;
          p_owner_user_id: string;
          p_source_id: string;
          p_source_type: string;
          p_title: string;
        };
        Returns: {
          cancelled_at: string | null;
          cancelled_by: string | null;
          client_id: string;
          completed_at: string | null;
          completed_by: string | null;
          created_at: string;
          created_by: string;
          due_at: string;
          id: string;
          note: string | null;
          organization_id: string;
          owner_user_id: string;
          resolution_note: string | null;
          source_id: string | null;
          source_type: string | null;
          status: string;
          title: string;
          updated_at: string;
          updated_by: string;
        };
        SetofOptions: {
          from: "*";
          to: "client_follow_ups";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_client_request: {
        Args: {
          p_actor_id: string;
          p_assigned_to: string;
          p_attempt_key?: string;
          p_callback_due_at?: string;
          p_caller_address: string;
          p_caller_email: string;
          p_caller_name: string;
          p_caller_phone: string;
          p_category: Database["public"]["Enums"]["request_category"];
          p_client_id: string;
          p_contact_id: string;
          p_details: string;
          p_equipment_id?: string;
          p_organization_id: string;
          p_received_at: string;
          p_request_number: string;
          p_site_id: string;
          p_source: Database["public"]["Enums"]["request_source"];
          p_summary: string;
          p_urgency: Database["public"]["Enums"]["request_urgency"];
        };
        Returns: {
          assigned_to: string | null;
          attempt_key: string | null;
          callback_due_at: string | null;
          caller_address: string | null;
          caller_email: string | null;
          caller_name: string | null;
          caller_phone: string | null;
          category: Database["public"]["Enums"]["request_category"];
          client_id: string | null;
          closed_at: string | null;
          closed_by: string | null;
          closed_note: string | null;
          closed_reason:
            | Database["public"]["Enums"]["request_close_reason"]
            | null;
          contact_id: string | null;
          converted_at: string | null;
          converted_by: string | null;
          converted_job_id: string | null;
          converted_offer_id: string | null;
          converted_project_id: string | null;
          created_at: string;
          created_by: string | null;
          details: string | null;
          equipment_id: string | null;
          id: string;
          organization_id: string;
          received_at: string;
          request_number: string | null;
          site_id: string | null;
          source: Database["public"]["Enums"]["request_source"];
          status: Database["public"]["Enums"]["request_status"];
          summary: string;
          updated_at: string;
          urgency: Database["public"]["Enums"]["request_urgency"];
        };
        SetofOptions: {
          from: "*";
          to: "client_requests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_employee_record: {
        Args: {
          p_actor_id: string;
          p_employee_number: string;
          p_entry_date: string;
          p_first_name: string;
          p_last_name: string;
          p_notes: string;
          p_organization_id: string;
        };
        Returns: string;
      };
      create_extra_offer: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_expected_version: number;
          p_extra_id: string;
          p_organization_id: string;
        };
        Returns: string;
      };
      create_installed_equipment: {
        Args: {
          p_actor_id: string;
          p_equipment_id: string;
          p_idempotency_key: string;
          p_organization_id: string;
          p_payload: Json;
        };
        Returns: {
          archive_reason: string | null;
          archived_at: string | null;
          archived_by: string | null;
          category: Database["public"]["Enums"]["installed_equipment_category"];
          client_id: string;
          commissioning_date: string | null;
          created_at: string;
          created_by: string;
          equipment_number: string;
          id: string;
          installation_date: string | null;
          location_detail: string | null;
          manufacturer: string | null;
          model: string | null;
          name: string;
          organization_id: string;
          parent_equipment_id: string | null;
          predecessor_equipment_id: string | null;
          site_id: string;
          source_number: string | null;
          state: Database["public"]["Enums"]["installed_equipment_state"];
          subtype:
            | Database["public"]["Enums"]["installed_equipment_subtype"]
            | null;
          technical_notes: string | null;
          updated_at: string;
          updated_by: string;
          version: number;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
          warranty_basis: string | null;
          warranty_end_date: string | null;
          warranty_provider: string | null;
          warranty_start_date: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "installed_equipment";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_invoice:
        | {
            Args: {
              p_actor_id: string;
              p_attempt_key: string;
              p_client_id: string;
              p_organization_id: string;
              p_work_id: string;
              p_work_kind: string;
            };
            Returns: string;
          }
        | {
            Args: {
              p_actor_id: string;
              p_attempt_key: string;
              p_client_id: string;
              p_kind: string;
              p_organization_id: string;
              p_work_id: string;
              p_work_kind: string;
            };
            Returns: string;
          };
      create_invoice_from_billing_step: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_expected_steps: number;
          p_kind: string;
          p_lines: Json;
          p_organization_id: string;
          p_step_id: string;
          p_totals: Json;
        };
        Returns: string;
      };
      create_job_instruction_item: {
        Args: {
          p_actor_id: string;
          p_after_item_id: string;
          p_content: string;
          p_job_id: string;
          p_organization_id: string;
        };
        Returns: string;
      };
      create_job_with_assignments: {
        Args: {
          p_actor_id: string;
          p_assessed_for_date: string;
          p_coverage_fingerprint: string;
          p_coverage_snapshot: Json;
          p_job: Json;
          p_organization_id: string;
          p_override_reason: string;
          p_record_assessment: boolean;
          p_requirements_snapshot: Json;
          p_selected_employee_record_ids: string[];
          p_selected_user_ids: string[];
          p_team_source_id: string;
          p_template_assessment: boolean;
          p_template_version_id: string;
        };
        Returns: {
          actual_completion_date: string | null;
          client_id: string | null;
          contact_id: string | null;
          created_at: string;
          created_by: string;
          description: string | null;
          estimated_duration_minutes: number | null;
          execution_state:
            | Database["public"]["Enums"]["work_execution_state"]
            | null;
          execution_version: number;
          id: string;
          job_number: string | null;
          location: string | null;
          organization_id: string;
          planned_date: string | null;
          planned_time: string | null;
          planned_working_minutes: number | null;
          priority: Database["public"]["Enums"]["job_priority"];
          project_id: string | null;
          site_id: string | null;
          source_number: string | null;
          status: Database["public"]["Enums"]["job_status"];
          title: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "jobs";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_job_with_visit_assessment: {
        Args: {
          p_actor_id: string;
          p_assessed_for_date: string;
          p_coverage_fingerprint: string;
          p_coverage_snapshot: Json;
          p_job: Json;
          p_organization_id: string;
          p_override_reason: string;
          p_record_assessment: boolean;
          p_requirements_snapshot: Json;
          p_selected_employee_record_ids: string[];
          p_selected_user_ids: string[];
          p_team_source_id: string;
          p_template_assessment: boolean;
          p_template_version_id: string;
          p_visit_assessment: Json;
        };
        Returns: {
          actual_completion_date: string | null;
          client_id: string | null;
          contact_id: string | null;
          created_at: string;
          created_by: string;
          description: string | null;
          estimated_duration_minutes: number | null;
          execution_state:
            | Database["public"]["Enums"]["work_execution_state"]
            | null;
          execution_version: number;
          id: string;
          job_number: string | null;
          location: string | null;
          organization_id: string;
          planned_date: string | null;
          planned_time: string | null;
          planned_working_minutes: number | null;
          priority: Database["public"]["Enums"]["job_priority"];
          project_id: string | null;
          site_id: string | null;
          source_number: string | null;
          status: Database["public"]["Enums"]["job_status"];
          title: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "jobs";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_leistung: {
        Args: {
          p_actor_id: string;
          p_cost_rate_cents: number;
          p_description: string;
          p_kind: string;
          p_leistung_number: string;
          p_name: string;
          p_organization_id: string;
          p_sale_price_cents: number;
          p_tax_rate_basis_points: number;
          p_unit: string;
          p_valid_from: string;
        };
        Returns: string;
      };
      create_maintenance_coverage: {
        Args: {
          p_actor_id: string;
          p_idempotency_key: string;
          p_maintenance_coverage_id: string;
          p_organization_id: string;
          p_payload: Json;
        };
        Returns: {
          client_id: string;
          coverage_number: string;
          created_at: string;
          created_by: string;
          description: string | null;
          id: string;
          notice_date: string | null;
          operational_note: string | null;
          organization_id: string;
          reference: string | null;
          renewal_date: string | null;
          review_due_date: string | null;
          site_id: string | null;
          status: Database["public"]["Enums"]["maintenance_coverage_status"];
          updated_at: string;
          updated_by: string;
          valid_from: string | null;
          valid_until: string | null;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "maintenance_coverages";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_maintenance_plan: {
        Args: {
          p_actor_id: string;
          p_idempotency_key: string;
          p_maintenance_plan_id: string;
          p_organization_id: string;
          p_payload: Json;
          p_revision_id: string;
        };
        Returns: {
          archived_at: string | null;
          archived_by: string | null;
          client_id: string;
          created_at: string;
          created_by: string;
          current_revision_id: string | null;
          generation_through_date: string | null;
          id: string;
          maintenance_coverage_id: string | null;
          organization_id: string;
          plan_number: string;
          site_id: string;
          status: Database["public"]["Enums"]["maintenance_plan_status"];
          updated_at: string;
          updated_by: string;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "maintenance_plans";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_maintenance_plan_with_due_work: {
        Args: {
          p_actor_id: string;
          p_idempotency_key: string;
          p_maintenance_plan_id: string;
          p_organization_id: string;
          p_payload: Json;
          p_revision_id: string;
          p_through_date: string;
        };
        Returns: {
          archived_at: string | null;
          archived_by: string | null;
          client_id: string;
          created_at: string;
          created_by: string;
          current_revision_id: string | null;
          generation_through_date: string | null;
          id: string;
          maintenance_coverage_id: string | null;
          organization_id: string;
          plan_number: string;
          site_id: string;
          status: Database["public"]["Enums"]["maintenance_plan_status"];
          updated_at: string;
          updated_by: string;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "maintenance_plans";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_maintenance_visit_job: {
        Args: {
          p_actor_id: string;
          p_assessed_for_date: string;
          p_coverage_fingerprint: string;
          p_coverage_snapshot: Json;
          p_expected_versions: number[];
          p_idempotency_key: string;
          p_job: Json;
          p_maintenance_due_work_ids: string[];
          p_organization_id: string;
          p_override_reason: string;
          p_reason: string;
          p_record_assessment: boolean;
          p_requirements_snapshot: Json;
          p_selected_employee_record_ids: string[];
          p_selected_user_ids: string[];
          p_team_source_id: string;
          p_template_assessment: boolean;
          p_template_version_id: string;
        };
        Returns: {
          actual_completion_date: string | null;
          client_id: string | null;
          contact_id: string | null;
          created_at: string;
          created_by: string;
          description: string | null;
          estimated_duration_minutes: number | null;
          execution_state:
            | Database["public"]["Enums"]["work_execution_state"]
            | null;
          execution_version: number;
          id: string;
          job_number: string | null;
          location: string | null;
          organization_id: string;
          planned_date: string | null;
          planned_time: string | null;
          planned_working_minutes: number | null;
          priority: Database["public"]["Enums"]["job_priority"];
          project_id: string | null;
          site_id: string | null;
          source_number: string | null;
          status: Database["public"]["Enums"]["job_status"];
          title: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "jobs";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_offer: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_client_id: string;
          p_contact_id: string;
          p_organization_id: string;
          p_site_id: string;
          p_title: string;
          p_work_id: string;
          p_work_kind: string;
        };
        Returns: string;
      };
      create_organization_from_subscription: {
        Args: { p_admin_id: string; p_name: string; p_unique_code: string };
        Returns: string;
      };
      create_organization_invite: {
        Args: {
          p_email: string;
          p_employee_record_id: string;
          p_invite_code: string;
          p_invited_role: Database["public"]["Enums"]["org_role"];
          p_organization_id: string;
        };
        Returns: {
          invite_id: string;
          replaced_invite_id: string;
        }[];
      };
      create_organization_with_defaults: {
        Args: { p_admin_id: string; p_name: string; p_unique_code: string };
        Returns: string;
      };
      create_organization_with_id: {
        Args: {
          p_admin_id: string;
          p_name: string;
          p_organization_id: string;
          p_unique_code: string;
        };
        Returns: string;
      };
      create_payroll_mapping_version: {
        Args: {
          p_actor_id: string;
          p_code_mappings: Json;
          p_employee_mappings: Json;
          p_operation_id: string;
          p_organization_id: string;
          p_request_hash: string;
        };
        Returns: string;
      };
      create_payroll_mapping_version_p1_23_base: {
        Args: {
          p_actor_id: string;
          p_code_mappings: Json;
          p_employee_mappings: Json;
          p_operation_id: string;
          p_organization_id: string;
          p_request_hash: string;
        };
        Returns: string;
      };
      create_personnel_onboarding_plan: {
        Args: {
          p_actor_id: string;
          p_employee_record_id: string;
          p_name: string;
          p_operation_id: string;
          p_organization_id: string;
          p_request_hash: string;
          p_target_start_date: string;
          p_template_version_id: string;
        };
        Returns: string;
      };
      create_planning_entry_materialized: {
        Args: {
          p_actor_id: string;
          p_assignments: Json;
          p_capacity_fingerprint?: string;
          p_capacity_snapshot?: Json;
          p_idempotency_key: string;
          p_occurrences: Json;
          p_organization_id: string;
          p_override_reason?: string;
          p_qualification_fingerprint?: string;
          p_qualification_snapshot?: Json;
          p_series: Json;
        };
        Returns: string[];
      };
      create_prefilled_deposit_invoice: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_client_id: string;
          p_expected_scope: Json;
          p_lines: Json;
          p_organization_id: string;
          p_totals: Json;
          p_work_id: string;
          p_work_kind: string;
        };
        Returns: string;
      };
      create_project_with_template: {
        Args: {
          p_actor_id: string;
          p_organization_id: string;
          p_project: Json;
          p_template_version_id: string;
        };
        Returns: {
          client_id: string | null;
          contact_id: string | null;
          created_at: string;
          created_by: string;
          description: string | null;
          execution_override_reason: string | null;
          execution_state_override:
            | Database["public"]["Enums"]["work_execution_state"]
            | null;
          execution_version: number;
          id: string;
          name: string;
          organization_id: string;
          planned_end_date: string | null;
          planned_start_date: string | null;
          project_number: string | null;
          site_id: string | null;
          status_override: Database["public"]["Enums"]["project_status"] | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "projects";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_purchase_order: {
        Args: {
          p_actor_id: string;
          p_job_id: string;
          p_kommission: string;
          p_lines: Json;
          p_location_id: string;
          p_operation_id: string;
          p_organization_id: string;
          p_project_id: string;
          p_state: string;
          p_supplier_id: string;
          p_supplier_order_number: string;
        };
        Returns: string;
      };
      create_responsibility_delegation: {
        Args: {
          p_actor_id: string;
          p_delegator_employee_record_id: string;
          p_note: string;
          p_organization_id: string;
          p_responsibility: Database["public"]["Enums"]["organization_responsibility"];
          p_substitute_employee_record_id: string;
          p_valid_from: string;
          p_valid_until: string;
        };
        Returns: string;
      };
      create_service_case: {
        Args: {
          p_actor_id: string;
          p_idempotency_key: string;
          p_organization_id: string;
          p_payload: Json;
          p_service_case_id: string;
        };
        Returns: {
          access_instructions: string | null;
          case_number: string;
          charge_context: Database["public"]["Enums"]["service_case_charge_context"];
          client_id: string;
          contact_id: string | null;
          created_at: string;
          created_by: string;
          id: string;
          intake_type: Database["public"]["Enums"]["service_case_intake_type"];
          job_id: string | null;
          organization_id: string;
          original_details: string | null;
          original_statement: string;
          resolution_note: string | null;
          site_id: string;
          source_request_id: string | null;
          status: Database["public"]["Enums"]["service_case_status"];
          summary: string;
          triage_note: string | null;
          updated_at: string;
          updated_by: string;
          urgency: Database["public"]["Enums"]["request_urgency"];
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "service_cases";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_sickness_report: {
        Args: {
          p_absence_type: string;
          p_actor_id: string;
          p_day_portion: string;
          p_employee_record_id: string;
          p_end_date: string;
          p_evidence_required: boolean;
          p_organization_id: string;
          p_self_reported: boolean;
          p_start_date: string;
        };
        Returns: {
          absence_type: string;
          cancellation_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          created_at: string;
          day_portion: string;
          employee_record_id: string;
          end_date: string | null;
          evidence_required: boolean;
          evidence_status: string;
          id: string;
          organization_id: string;
          reported_by: string | null;
          start_date: string;
          status: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "sickness_reports";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_team: {
        Args: {
          p_actor_id: string;
          p_description: string;
          p_name: string;
          p_organization_id: string;
        };
        Returns: string;
      };
      create_time_account_policy_version: {
        Args: {
          p_actor_id: string;
          p_credit_rules: Json;
          p_effective_from: string;
          p_is_default: boolean;
          p_name: string;
          p_night_window_end: string;
          p_night_window_start: string;
          p_operation_id: string;
          p_organization_id: string;
          p_policy_id: string;
          p_request_hash: string;
          p_sickness_treatment: Database["public"]["Enums"]["time_absence_treatment"];
          p_supplement_rules: Json;
          p_vacation_treatment: Database["public"]["Enums"]["time_absence_treatment"];
          p_warning_rules: Json;
        };
        Returns: string;
      };
      create_time_correction_request: {
        Args: {
          p_actor_id: string;
          p_before_snapshot: Json;
          p_kind: string;
          p_operation_id: string;
          p_organization_id: string;
          p_proposed_snapshot: Json;
          p_reason: string;
          p_request?: Json;
          p_responsibility_snapshot?: Json;
          p_source_fingerprint: string;
          p_source_scope_key: string;
          p_sources: Json;
          p_subject_employee_record_id: string;
        };
        Returns: Json;
      };
      create_vacation_request: {
        Args: {
          p_actor_id: string;
          p_comment: string;
          p_day_portion: string;
          p_employee_record_id: string;
          p_end_date: string;
          p_organization_id: string;
          p_preview_days_by_year: Json;
          p_start_date: string;
        };
        Returns: {
          approved_days_by_year: Json | null;
          cancellation_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          comment: string | null;
          created_at: string;
          day_portion: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_comment: string | null;
          employee_record_id: string;
          end_date: string;
          id: string;
          organization_id: string;
          requested_by: string | null;
          start_date: string;
          status: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "vacation_requests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_work_artifact_revision:
        | {
            Args: {
              p_actor_id: string;
              p_artifact_id: string;
              p_captured_at: string;
              p_content: Json;
              p_correction_reason: string;
              p_corrects_revision_id: string;
              p_expected_version: number;
              p_job_id: string;
              p_kind: Database["public"]["Enums"]["work_artifact_kind"];
              p_organization_id: string;
              p_project_id: string;
              p_revision_id: string;
              p_submit: boolean;
              p_submit_action_id: string;
              p_title: string;
              p_visibility: Database["public"]["Enums"]["work_artifact_visibility"];
            };
            Returns: Json;
          }
        | {
            Args: {
              p_actor_id: string;
              p_artifact_id: string;
              p_captured_at: string;
              p_content: Json;
              p_correction_reason: string;
              p_corrects_revision_id: string;
              p_draft_changed_at: string;
              p_expected_version: number;
              p_job_id: string;
              p_kind: Database["public"]["Enums"]["work_artifact_kind"];
              p_organization_id: string;
              p_project_id: string;
              p_revision_id: string;
              p_submit: boolean;
              p_submit_action_id: string;
              p_title: string;
              p_visibility: Database["public"]["Enums"]["work_artifact_visibility"];
            };
            Returns: Json;
          };
      create_work_template: {
        Args: {
          p_actor_id: string;
          p_description?: string;
          p_name: string;
          p_organization_id: string;
          p_target_type: string;
        };
        Returns: string;
      };
      create_work_template_draft: {
        Args: {
          p_actor_id: string;
          p_organization_id: string;
          p_template_id: string;
        };
        Returns: string;
      };
      decide_ai_card: {
        Args: {
          p_arguments: Json;
          p_decision: string;
          p_organization_id: string;
          p_thread_id: string;
          p_user_id: string;
        };
        Returns: Json;
      };
      decide_entry_change_request: {
        Args: {
          p_actor_id: string;
          p_decision: string;
          p_organization_id: string;
          p_request_id: string;
        };
        Returns: {
          change_type: Database["public"]["Enums"]["entry_change_type"];
          created_at: string;
          entry_id: string;
          id: string;
          organization_id: string;
          original_timestamp: string | null;
          paired_entry_id: string | null;
          proposed_timestamp: string | null;
          requested_by: string;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: Database["public"]["Enums"]["change_request_status"];
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "entry_change_requests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      decide_order_extra: {
        Args: {
          p_actor_id: string;
          p_amount_cents: number;
          p_attempt_key: string;
          p_expected_version: number;
          p_extra_id: string;
          p_organization_id: string;
          p_reason: string;
          p_step: string;
        };
        Returns: Json;
      };
      decide_organization_memory_proposal: {
        Args: {
          p_approve: boolean;
          p_organization_id: string;
          p_proposal_id: string;
          p_user_id: string;
        };
        Returns: number;
      };
      decide_time_account_adjustment: {
        Args: {
          p_actor_id: string;
          p_decision: Database["public"]["Enums"]["time_period_finding_decision"];
          p_expected_version: number;
          p_operation_id: string;
          p_organization_id: string;
          p_reason: string;
          p_request_id: string;
        };
        Returns: string;
      };
      decide_time_correction: {
        Args: {
          p_actor_id: string;
          p_comment: string;
          p_decision: string;
          p_expected_revision: number;
          p_operation_id: string;
          p_request_id: string;
          p_responsibility_snapshot: Json;
        };
        Returns: Json;
      };
      decide_time_correction_batch: {
        Args: {
          p_actor_id: string;
          p_comment: string;
          p_decision: string;
          p_expected_revisions: number[];
          p_operation_ids: string[];
          p_request_ids: string[];
          p_responsibility_snapshot: Json;
        };
        Returns: Json;
      };
      decide_time_period_finding: {
        Args: {
          p_actor_id: string;
          p_decision: Database["public"]["Enums"]["time_period_finding_decision"];
          p_finding_id: string;
          p_operation_id: string;
          p_organization_id: string;
          p_reason: string;
        };
        Returns: string;
      };
      decide_vacation_request: {
        Args: {
          p_actor_id: string;
          p_approved_days_by_year: Json;
          p_comment: string;
          p_decision: string;
          p_organization_id: string;
          p_request_id: string;
        };
        Returns: {
          approved_days_by_year: Json | null;
          cancellation_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          comment: string | null;
          created_at: string;
          day_portion: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_comment: string | null;
          employee_record_id: string;
          end_date: string;
          id: string;
          organization_id: string;
          requested_by: string | null;
          start_date: string;
          status: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "vacation_requests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      delete_document_folder: {
        Args: {
          p_actor_id: string;
          p_folder_id: string;
          p_organization_id: string;
        };
        Returns: number;
      };
      delete_employment_condition: {
        Args: {
          p_actor_id: string;
          p_condition_id: string;
          p_organization_id: string;
        };
        Returns: undefined;
      };
      delete_instruction_item: {
        Args: { p_item_id: string; p_organization_id: string };
        Returns: undefined;
      };
      delete_invoice_draft: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_expected_version: number;
          p_invoice_id: string;
          p_organization_id: string;
        };
        Returns: undefined;
      };
      delete_invoice_number_series: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_organization_id: string;
          p_series_id: string;
        };
        Returns: undefined;
      };
      delete_organization: {
        Args: {
          p_actor_id: string;
          p_confirmation_name: string;
          p_organization_id: string;
        };
        Returns: undefined;
      };
      delete_organization_with_files: {
        Args: {
          p_actor_id: string;
          p_confirmation_name: string;
          p_organization_id: string;
          p_storage_paths: string[];
        };
        Returns: undefined;
      };
      delete_time_entries: {
        Args: {
          p_actor_id: string;
          p_authorized_user_ids: string[];
          p_entry_ids: string[];
          p_organization_id: string;
        };
        Returns: number;
      };
      delete_unlinked_client: {
        Args: {
          p_actor_id: string;
          p_client_id: string;
          p_organization_id: string;
        };
        Returns: Json;
      };
      delete_work_schedule: {
        Args: {
          p_actor_id: string;
          p_organization_id: string;
          p_schedule_id: string;
        };
        Returns: undefined;
      };
      discard_ai_thread_file: {
        Args: {
          p_file_id: string;
          p_organization_id: string;
          p_user_id: string;
        };
        Returns: undefined;
      };
      discard_ids_basket: {
        Args: {
          p_actor_id: string;
          p_basket_id: string;
          p_organization_id: string;
        };
        Returns: undefined;
      };
      discard_inventory_stock_count: {
        Args: {
          p_actor_id: string;
          p_organization_id: string;
          p_stock_count_id: string;
        };
        Returns: undefined;
      };
      discard_unsent_organization_invite: {
        Args: {
          p_invite_id: string;
          p_organization_id: string;
          p_replaced_invite_id: string;
        };
        Returns: boolean;
      };
      discard_work_artifact_signature_upload: {
        Args: {
          p_actor_id: string;
          p_document_id: string;
          p_organization_id: string;
        };
        Returns: string;
      };
      dissolve_team: {
        Args: {
          p_actor_id: string;
          p_organization_id: string;
          p_reason: string;
          p_team_id: string;
        };
        Returns: undefined;
      };
      end_client_site_role: {
        Args: {
          p_actor_id: string;
          p_ends_on: string;
          p_organization_id: string;
          p_role_id: string;
        };
        Returns: {
          client_id: string;
          created_at: string;
          created_by: string | null;
          ended_by: string | null;
          ends_on: string | null;
          holder_client_id: string;
          id: string;
          organization_id: string;
          role: string;
          site_id: string;
          starts_on: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "client_site_roles";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      end_on_call_shift: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_organization_id: string;
          p_shift_id: string;
        };
        Returns: Json;
      };
      end_responsibility_delegation: {
        Args: {
          p_actor_id: string;
          p_delegation_id: string;
          p_revoked_from: string;
        };
        Returns: undefined;
      };
      end_sickness_report: {
        Args: {
          p_actor_id: string;
          p_end_date: string;
          p_organization_id: string;
          p_report_id: string;
        };
        Returns: {
          absence_type: string;
          cancellation_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          created_at: string;
          day_portion: string;
          employee_record_id: string;
          end_date: string | null;
          evidence_required: boolean;
          evidence_status: string;
          id: string;
          organization_id: string;
          reported_by: string | null;
          start_date: string;
          status: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "sickness_reports";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      end_team_membership: {
        Args: {
          p_actor_id: string;
          p_membership_id: string;
          p_organization_id: string;
          p_valid_until: string;
        };
        Returns: undefined;
      };
      end_work_lead: {
        Args: {
          p_actor_id: string;
          p_expected_lead_id: string;
          p_job_id: string;
          p_organization_id: string;
          p_project_id: string;
        };
        Returns: Json;
      };
      ensure_inventory_defaults: {
        Args: { p_actor_id: string; p_org_id: string };
        Returns: undefined;
      };
      expire_werkflow_billing_mail: {
        Args: { p_mail_id: string; p_organization_id: string };
        Returns: boolean;
      };
      export_work_artifact: {
        Args: {
          p_action_id: string;
          p_actor_id: string;
          p_artifact_id: string;
          p_content_hash: string;
          p_document_id: string;
          p_expected_version: number;
          p_file_name: string;
          p_link_id: string;
          p_organization_id: string;
          p_renderer_version: string;
          p_revision_id: string;
          p_size_bytes: number;
          p_storage_path: string;
        };
        Returns: Json;
      };
      extend_planning_series_materialization: {
        Args: {
          p_actor_id: string;
          p_assignments: Json;
          p_capacity_fingerprint?: string;
          p_capacity_snapshot?: Json;
          p_expected_generated_through_local: string;
          p_occurrences: Json;
          p_organization_id: string;
          p_override_reason?: string;
          p_qualification_fingerprint?: string;
          p_qualification_snapshot?: Json;
          p_series_id: string;
        };
        Returns: string[];
      };
      fail_organization_export_part: {
        Args: {
          p_actor_id: string;
          p_failure_reason: string;
          p_organization_id: string;
          p_part_id: string;
        };
        Returns: undefined;
      };
      fail_payroll_export: {
        Args: {
          p_actor_id: string;
          p_export_id: string;
          p_failure_reason: string;
          p_operation_id: string;
          p_organization_id: string;
        };
        Returns: string;
      };
      fail_payroll_export_p1_23_base: {
        Args: {
          p_actor_id: string;
          p_export_id: string;
          p_failure_reason: string;
          p_operation_id: string;
          p_organization_id: string;
        };
        Returns: string;
      };
      file_document: {
        Args: {
          p_actor_id: string;
          p_document_id: string;
          p_organization_id: string;
        };
        Returns: {
          category: string;
          copied_from_document_id: string | null;
          created_at: string;
          current_version_number: number;
          delete_reason: string | null;
          deleted_at: string | null;
          deleted_by: string | null;
          display_name: string;
          document_date: string;
          filed_at: string | null;
          filed_by: string | null;
          folder_id: string | null;
          id: string;
          metadata: Json;
          mime_type: string | null;
          organization_id: string;
          original_file_name: string;
          retention_class:
            | Database["public"]["Enums"]["document_retention_class"]
            | null;
          retention_ends_on: string | null;
          size_bytes: number;
          source_reference: string | null;
          source_system: string | null;
          storage_bucket: string;
          storage_path: string;
          updated_at: string;
          uploaded_by: string;
        };
        SetofOptions: {
          from: "*";
          to: "documents";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      file_problem_report_for_caller: {
        Args: {
          p_actor_id: string;
          p_description: string;
          p_organization_id: string;
          p_report_id: string;
          p_reporter_id: string;
          p_support_ids: string[];
        };
        Returns: number;
      };
      finalize_document_upload: {
        Args: {
          p_actor_id: string;
          p_category: string;
          p_display_name: string;
          p_document_id: string;
          p_folder_id: string;
          p_link_kind: string;
          p_link_target_id: string;
          p_mime_type: string;
          p_organization_id: string;
          p_original_file_name: string;
          p_size_bytes: number;
          p_storage_path: string;
        };
        Returns: {
          category: string;
          copied_from_document_id: string | null;
          created_at: string;
          current_version_number: number;
          delete_reason: string | null;
          deleted_at: string | null;
          deleted_by: string | null;
          display_name: string;
          document_date: string;
          filed_at: string | null;
          filed_by: string | null;
          folder_id: string | null;
          id: string;
          metadata: Json;
          mime_type: string | null;
          organization_id: string;
          original_file_name: string;
          retention_class:
            | Database["public"]["Enums"]["document_retention_class"]
            | null;
          retention_ends_on: string | null;
          size_bytes: number;
          source_reference: string | null;
          source_system: string | null;
          storage_bucket: string;
          storage_path: string;
          updated_at: string;
          uploaded_by: string;
        };
        SetofOptions: {
          from: "*";
          to: "documents";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      finalize_document_version_upload: {
        Args: {
          p_actor_id: string;
          p_document_id: string;
          p_expected_version_number: number;
          p_mime_type: string;
          p_organization_id: string;
          p_original_file_name: string;
          p_size_bytes: number;
          p_storage_path: string;
        };
        Returns: {
          category: string;
          copied_from_document_id: string | null;
          created_at: string;
          current_version_number: number;
          delete_reason: string | null;
          deleted_at: string | null;
          deleted_by: string | null;
          display_name: string;
          document_date: string;
          filed_at: string | null;
          filed_by: string | null;
          folder_id: string | null;
          id: string;
          metadata: Json;
          mime_type: string | null;
          organization_id: string;
          original_file_name: string;
          retention_class:
            | Database["public"]["Enums"]["document_retention_class"]
            | null;
          retention_ends_on: string | null;
          size_bytes: number;
          source_reference: string | null;
          source_system: string | null;
          storage_bucket: string;
          storage_path: string;
          updated_at: string;
          uploaded_by: string;
        };
        SetofOptions: {
          from: "*";
          to: "documents";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      finalize_payroll_export: {
        Args: {
          p_actor_id: string;
          p_document_id: string;
          p_export_id: string;
          p_operation_id: string;
          p_organization_id: string;
          p_size_bytes: number;
          p_zip_sha256: string;
        };
        Returns: string;
      };
      finalize_personnel_document_metadata: {
        Args: {
          p_access_class: Database["public"]["Enums"]["personnel_document_access_class"];
          p_actor_id: string;
          p_category: string;
          p_display_name: string;
          p_document_id: string;
          p_document_type: string;
          p_employee_record_id: string;
          p_evidence_state: Database["public"]["Enums"]["personnel_document_evidence_state"];
          p_mime_type: string;
          p_operation_id: string;
          p_organization_id: string;
          p_original_file_name: string;
          p_request_hash: string;
          p_size_bytes: number;
          p_storage_bucket: string;
          p_storage_path: string;
          p_valid_until: string;
        };
        Returns: string;
      };
      finalize_personnel_document_metadata_base: {
        Args: {
          p_access_class: Database["public"]["Enums"]["personnel_document_access_class"];
          p_actor_id: string;
          p_category: string;
          p_display_name: string;
          p_document_id: string;
          p_document_type: string;
          p_employee_record_id: string;
          p_evidence_state: Database["public"]["Enums"]["personnel_document_evidence_state"];
          p_mime_type: string;
          p_operation_id: string;
          p_organization_id: string;
          p_original_file_name: string;
          p_request_hash: string;
          p_size_bytes: number;
          p_storage_bucket: string;
          p_storage_path: string;
          p_valid_until: string;
        };
        Returns: string;
      };
      finalize_work_artifact_export: {
        Args: {
          p_action_id: string;
          p_actor_id: string;
          p_artifact_id: string;
          p_content_hash: string;
          p_document_id: string;
          p_expected_version: number;
          p_link_id: string;
          p_organization_id: string;
          p_renderer_version: string;
          p_revision_id: string;
        };
        Returns: Json;
      };
      find_client_duplicates: {
        Args: {
          p_address: string;
          p_customer_number: string;
          p_email: string;
          p_limit: number;
          p_name: string;
          p_organization_id: string;
          p_phone: string;
        };
        Returns: {
          client_id: string;
          client_name: string;
          matched_on: string[];
        }[];
      };
      find_client_request_caller_matches: {
        Args: {
          p_limit: number;
          p_organization_id: string;
          p_request_id: string;
        };
        Returns: {
          client_id: string;
          client_name: string;
          matched_on: string[];
        }[];
      };
      finish_werkflow_checkout: {
        Args: {
          p_attempt: number;
          p_expires_at?: string;
          p_organization_id: string;
          p_session_id?: string;
          p_session_url?: string;
        };
        Returns: boolean;
      };
      fulfill_instruction_evidence: {
        Args: {
          p_actor_id: string;
          p_artifact_revision_id: string;
          p_document_id: string;
          p_evidence_requirement_id: string;
          p_fulfillment_id: string;
          p_note: string;
          p_organization_id: string;
        };
        Returns: {
          artifact_revision_id: string | null;
          created_at: string;
          created_by: string;
          document_id: string | null;
          evidence_requirement_id: string;
          id: string;
          note: string | null;
          organization_id: string;
          removal_reason: string | null;
          removed_at: string | null;
          removed_by: string | null;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "job_instruction_item_evidence_fulfillments";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      generate_job_number: { Args: { p_org_id: string }; Returns: string };
      generate_maintenance_due_work: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
          p_maintenance_plan_id: string;
          p_organization_id: string;
          p_through_date: string;
        };
        Returns: {
          completed_on: string | null;
          created_at: string;
          created_by: string;
          due_date: string;
          exception_reason: string | null;
          id: string;
          job_id: string | null;
          maintenance_plan_id: string;
          maintenance_plan_revision_id: string;
          next_due_date: string | null;
          organization_id: string;
          original_due_date: string;
          planning_occurrence_id: string | null;
          return_for_due_work_id: string | null;
          scope_outcome:
            | Database["public"]["Enums"]["maintenance_scope_outcome"]
            | null;
          status: Database["public"]["Enums"]["maintenance_due_status"];
          updated_at: string;
          updated_by: string;
          version: number;
          window_end_date: string;
          window_start_date: string;
        }[];
        SetofOptions: {
          from: "*";
          to: "maintenance_due_work";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      generate_personnel_number: {
        Args: { p_org_id: string };
        Returns: string;
      };
      generate_project_number: { Args: { p_org_id: string }; Returns: string };
      generate_request_number: { Args: { p_org_id: string }; Returns: string };
      get_artifact_extra_state: {
        Args: { p_artifact_id: string; p_organization_id: string };
        Returns: Json;
      };
      get_billing_review: {
        Args: { p_kind: string; p_organization_id: string; p_work_id: string };
        Returns: Json;
      };
      get_client_payment_terms: {
        Args: { p_client_id: string; p_organization_id: string };
        Returns: Json;
      };
      get_invite_by_code: {
        Args: { p_invite_code: string };
        Returns: {
          email: string;
          expires_at: string;
          id: string;
          invited_role: Database["public"]["Enums"]["org_role"];
          org_name: string;
          organization_id: string;
          status: Database["public"]["Enums"]["invite_status"];
        }[];
      };
      get_invoice: {
        Args: { p_invoice_id: string; p_organization_id: string };
        Returns: Json;
      };
      get_invoice_created_by_attempt: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_organization_id: string;
        };
        Returns: string;
      };
      get_invoice_next_number: {
        Args: { p_invoice_id: string; p_organization_id: string };
        Returns: Json;
      };
      get_invoice_number_series: {
        Args: { p_organization_id: string };
        Returns: Json;
      };
      get_invoice_release: {
        Args: { p_invoice_id?: string; p_organization_id: string };
        Returns: Json;
      };
      get_invoice_settings: {
        Args: { p_organization_id: string };
        Returns: Json;
      };
      get_invoice_with_billing_positions: {
        Args: { p_invoice_id: string; p_organization_id: string };
        Returns: Json;
      };
      get_invoice_with_line_sources: {
        Args: { p_invoice_id: string; p_organization_id: string };
        Returns: Json;
      };
      get_offer: {
        Args: { p_offer_id: string; p_organization_id: string };
        Returns: Json;
      };
      get_offer_decisions: {
        Args: { p_offer_id: string; p_organization_id: string };
        Returns: Json;
      };
      get_offer_extra: {
        Args: { p_offer_id: string; p_organization_id: string };
        Returns: Json;
      };
      get_offer_order: {
        Args: { p_offer_id: string; p_organization_id: string };
        Returns: Json;
      };
      get_offer_package: {
        Args: { p_organization_id: string; p_package_id: string };
        Returns: Json;
      };
      get_offer_price_condition: {
        Args: {
          p_leistung_id?: string;
          p_offer_id: string;
          p_on_date: string;
          p_organization_id: string;
        };
        Returns: Json;
      };
      get_offer_with_costs: {
        Args: { p_offer_id: string; p_organization_id: string };
        Returns: Json;
      };
      get_offer_with_revisions: {
        Args: { p_offer_id: string; p_organization_id: string };
        Returns: Json;
      };
      get_order_extra_rate_inputs: {
        Args: { p_extra_id: string; p_organization_id: string };
        Returns: Json;
      };
      get_org_members_for_user: {
        Args: { p_org_id: string; p_user_id: string };
        Returns: {
          email: string;
          first_name: string;
          joined_at: string;
          last_name: string;
          role: Database["public"]["Enums"]["org_role"];
          user_id: string;
        }[];
      };
      get_organization_deletion_scope: {
        Args: { p_organization_id: string };
        Returns: Json;
      };
      get_site_billing_recipient: {
        Args: { p_organization_id: string; p_site_id: string };
        Returns: Json;
      };
      get_time_period_source_fingerprint: {
        Args: {
          p_actor_id: string;
          p_organization_id: string;
          p_period_end_date: string;
          p_period_start_date: string;
        };
        Returns: string;
      };
      get_user_admin_or_manager_org_ids: {
        Args: { p_user_id: string };
        Returns: string[];
      };
      get_user_org_ids: { Args: { p_user_id: string }; Returns: string[] };
      get_work_billing_parties: {
        Args: { p_kind: string; p_organization_id: string; p_work_id: string };
        Returns: Json;
      };
      get_work_billing_position_corrections: {
        Args: {
          p_organization_id: string;
          p_work_id: string;
          p_work_kind: string;
        };
        Returns: Json;
      };
      get_work_charging_bases: {
        Args: { p_kind: string; p_organization_id: string; p_work_id: string };
        Returns: Json;
      };
      get_work_charging_inputs: {
        Args: {
          p_kind: string;
          p_on_date: string;
          p_organization_id: string;
          p_work_id: string;
        };
        Returns: Json;
      };
      get_work_extras: {
        Args: {
          p_kind: string;
          p_limit: number;
          p_organization_id: string;
          p_work_id: string;
        };
        Returns: Json;
      };
      get_work_handover_gate_snapshot: {
        Args: {
          p_actor_id: string;
          p_organization_id: string;
          p_target_id: string;
          p_target_type: string;
        };
        Returns: Json;
      };
      get_work_invoiced_billing_positions: {
        Args: {
          p_organization_id: string;
          p_work_id: string;
          p_work_kind: string;
        };
        Returns: Json;
      };
      get_work_lifecycle_snapshot: {
        Args: {
          p_actor_id: string;
          p_organization_id: string;
          p_target_id: string;
          p_target_type: string;
        };
        Returns: Json;
      };
      get_work_orders: {
        Args: { p_kind: string; p_organization_id: string; p_work_id: string };
        Returns: Json;
      };
      get_work_scope: {
        Args: { p_kind: string; p_organization_id: string; p_work_id: string };
        Returns: Json;
      };
      get_work_skonto_terms: {
        Args: { p_kind: string; p_organization_id: string; p_work_id: string };
        Returns: Json;
      };
      hand_out_problem_report: {
        Args: {
          p_organization_id: string;
          p_report_id: string;
          p_scrub_revision: number;
          p_scrub_version: number;
          p_support_ids: string[];
        };
        Returns: Json;
      };
      hand_out_problem_report_screenshot: {
        Args: {
          p_organization_id: string;
          p_report_id: string;
          p_support_ids: string[];
        };
        Returns: Json;
      };
      hand_over_on_call_shift: {
        Args: {
          p_actor_id: string;
          p_confirm_overlap: boolean;
          p_expected_version: number;
          p_handover_note: string;
          p_member_ids: string[];
          p_next_ends_at: string;
          p_next_label: string;
          p_next_shift_id: string;
          p_organization_id: string;
          p_shift_id: string;
        };
        Returns: Json;
      };
      hand_over_personnel_work: {
        Args: {
          p_actor_id: string;
          p_assessments: Json;
          p_employee_record_id: string;
          p_handover_from: string;
          p_organization_id: string;
          p_override_reason: string;
          p_rows: Json;
        };
        Returns: number;
      };
      import_inventory_row: {
        Args: {
          p_actor_id: string;
          p_barcode: string;
          p_category_name: string;
          p_import_batch_id: string;
          p_item: Json;
          p_location_name: string;
          p_organization_id: string;
          p_quantity: number;
          p_reason: string;
          p_supplier_name: string;
        };
        Returns: string;
      };
      issue_final_invoice: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_deductions: Json;
          p_expected_issue_date: string;
          p_expected_number: string;
          p_expected_version: number;
          p_invoice_id: string;
          p_organization_id: string;
          p_original_content_hash?: string;
          p_original_document_id?: string;
          p_original_file_name?: string;
          p_original_size_bytes?: number;
          p_original_storage_path?: string;
          p_snapshot: Json;
          p_totals: Json;
        };
        Returns: Json;
      };
      issue_final_invoice_with_allowances: {
        Args: {
          p_actor_id: string;
          p_allowances: Json;
          p_attempt_key: string;
          p_deductions: Json;
          p_expected_issue_date: string;
          p_expected_number: string;
          p_expected_version: number;
          p_invoice_id: string;
          p_organization_id: string;
          p_original_content_hash?: string;
          p_original_document_id?: string;
          p_original_file_name?: string;
          p_original_size_bytes?: number;
          p_original_storage_path?: string;
          p_prepayment_skonto_removed: boolean;
          p_skonto_tiers: Json;
          p_snapshot: Json;
          p_totals: Json;
        };
        Returns: Json;
      };
      issue_final_invoice_with_work_skonto: {
        Args: {
          p_actor_id: string;
          p_allowances: Json;
          p_attempt_key: string;
          p_deductions: Json;
          p_expected_issue_date: string;
          p_expected_number: string;
          p_expected_version: number;
          p_invoice_id: string;
          p_organization_id: string;
          p_original_content_hash?: string;
          p_original_document_id?: string;
          p_original_file_name?: string;
          p_original_size_bytes?: number;
          p_original_storage_path?: string;
          p_prepayment_skonto_removed: boolean;
          p_skonto_tiers: Json;
          p_snapshot: Json;
          p_totals: Json;
        };
        Returns: Json;
      };
      issue_invoice: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_expected_issue_date: string;
          p_expected_number: string;
          p_expected_version: number;
          p_invoice_id: string;
          p_organization_id: string;
          p_original_content_hash?: string;
          p_original_document_id?: string;
          p_original_file_name?: string;
          p_original_size_bytes?: number;
          p_original_storage_path?: string;
          p_snapshot: Json;
        };
        Returns: Json;
      };
      issue_planning_dispatch: {
        Args: {
          p_actor_id: string;
          p_job_id?: string;
          p_note?: string;
          p_occurrence_id?: string;
          p_organization_id: string;
          p_readiness_fingerprint?: string;
          p_readiness_snapshot?: Json;
          p_recipient_employee_record_ids?: string[];
          p_request_id?: string;
        };
        Returns: string;
      };
      issue_werkflow_invoice: {
        Args: {
          p_buyer: Json;
          p_due_cents: number;
          p_file_key: string;
          p_file_sha256: string;
          p_file_size_bytes: number;
          p_gross_cents: number;
          p_issue_date: string;
          p_line_names?: string[];
          p_net_cents: number;
          p_number: string;
          p_organization_id: string;
          p_paid_cents: number;
          p_payment_means: string;
          p_rules_release: string;
          p_service_end?: string;
          p_service_start?: string;
          p_stripe_customer_id: string;
          p_stripe_event_id: string;
          p_stripe_invoice_id: string;
          p_tax_cents: number;
        };
        Returns: string;
      };
      issue_werkflow_storno: {
        Args: {
          p_cancels_invoice_id: string;
          p_organization_id: string;
          p_replacement: Json;
          p_storno: Json;
          p_stripe_credit_note_id: string;
          p_stripe_event_id: string;
        };
        Returns: string;
      };
      leistung_prices_on_day: {
        Args: {
          p_leistung_ids: string[];
          p_on_date: string;
          p_organization_id: string;
        };
        Returns: {
          cost_rate_cents: number;
          leistung_id: string;
          price_version_id: string;
          sale_price_cents: number;
          tax_rate_basis_points: number;
          unit: string;
          valid_from: string;
        }[];
      };
      link_installed_equipment_source: {
        Args: {
          p_actor_id: string;
          p_equipment_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
          p_organization_id: string;
          p_reason: string;
          p_source: Json;
        };
        Returns: {
          archive_reason: string | null;
          archived_at: string | null;
          archived_by: string | null;
          category: Database["public"]["Enums"]["installed_equipment_category"];
          client_id: string;
          commissioning_date: string | null;
          created_at: string;
          created_by: string;
          equipment_number: string;
          id: string;
          installation_date: string | null;
          location_detail: string | null;
          manufacturer: string | null;
          model: string | null;
          name: string;
          organization_id: string;
          parent_equipment_id: string | null;
          predecessor_equipment_id: string | null;
          site_id: string;
          source_number: string | null;
          state: Database["public"]["Enums"]["installed_equipment_state"];
          subtype:
            | Database["public"]["Enums"]["installed_equipment_subtype"]
            | null;
          technical_notes: string | null;
          updated_at: string;
          updated_by: string;
          version: number;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
          warranty_basis: string | null;
          warranty_end_date: string | null;
          warranty_provider: string | null;
          warranty_start_date: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "installed_equipment";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      link_maintenance_due_visit: {
        Args: {
          p_actor_id: string;
          p_expected_versions: number[];
          p_idempotency_key: string;
          p_job_id: string;
          p_maintenance_due_work_ids: string[];
          p_organization_id: string;
          p_planning_occurrence_id: string;
          p_reason: string;
        };
        Returns: {
          completed_on: string | null;
          created_at: string;
          created_by: string;
          due_date: string;
          exception_reason: string | null;
          id: string;
          job_id: string | null;
          maintenance_plan_id: string;
          maintenance_plan_revision_id: string;
          next_due_date: string | null;
          organization_id: string;
          original_due_date: string;
          planning_occurrence_id: string | null;
          return_for_due_work_id: string | null;
          scope_outcome:
            | Database["public"]["Enums"]["maintenance_scope_outcome"]
            | null;
          status: Database["public"]["Enums"]["maintenance_due_status"];
          updated_at: string;
          updated_by: string;
          version: number;
          window_end_date: string;
          window_start_date: string;
        }[];
        SetofOptions: {
          from: "*";
          to: "maintenance_due_work";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      link_maintenance_service_case: {
        Args: {
          p_actor_id: string;
          p_expected_due_version: number;
          p_idempotency_key: string;
          p_maintenance_due_work_id: string;
          p_maintenance_plan_id: string;
          p_organization_id: string;
          p_reason: string;
          p_service_case_id: string;
        };
        Returns: {
          created_at: string;
          created_by: string;
          id: string;
          maintenance_due_work_id: string;
          maintenance_plan_id: string;
          organization_id: string;
          reason: string;
          service_case_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "maintenance_service_case_links";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      link_service_case_evidence: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
          p_organization_id: string;
          p_service_case_id: string;
          p_work_artifact_revision_id: string;
        };
        Returns: {
          created_at: string;
          created_by: string;
          id: string;
          organization_id: string;
          service_case_id: string;
          work_artifact_revision_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "service_case_evidence_links";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      link_service_case_relation: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
          p_organization_id: string;
          p_reason: string;
          p_related_service_case_id: string;
          p_relation_type: Database["public"]["Enums"]["service_case_relation_type"];
          p_service_case_id: string;
        };
        Returns: {
          created_at: string;
          created_by: string;
          id: string;
          organization_id: string;
          reason: string;
          related_service_case_id: string;
          relation_type: Database["public"]["Enums"]["service_case_relation_type"];
          service_case_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "service_case_relations";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      link_work_artifact_document: {
        Args: {
          p_actor_id: string;
          p_artifact_id: string;
          p_content_hash: string;
          p_description: string;
          p_document_id: string;
          p_expected_version: number;
          p_link_id: string;
          p_organization_id: string;
          p_relation: Database["public"]["Enums"]["work_artifact_document_relation"];
          p_renderer_version: string;
          p_revision_id: string;
        };
        Returns: Json;
      };
      link_work_artifact_source: {
        Args: {
          p_actor_id: string;
          p_artifact_id: string;
          p_description: string;
          p_expected_version: number;
          p_inventory_movement_id: string;
          p_link_id: string;
          p_organization_id: string;
          p_revision_id: string;
          p_time_entry_id: string;
        };
        Returns: Json;
      };
      link_work_artifact_time_segment: {
        Args: {
          p_actor_id: string;
          p_artifact_id: string;
          p_description: string;
          p_expected_version: number;
          p_link_id: string;
          p_organization_id: string;
          p_revision_id: string;
          p_time_segment_id: string;
        };
        Returns: Json;
      };
      link_work_dependency_artifact_approval: {
        Args: {
          p_action_id: string;
          p_actor_id: string;
          p_dependency_id: string;
          p_expected_version: number;
          p_organization_id: string;
          p_reason: string;
        };
        Returns: {
          artifact_approval_action_id: string | null;
          created_at: string;
          created_by: string | null;
          declared_kind:
            | Database["public"]["Enums"]["work_declared_dependency_kind"]
            | null;
          dependent_job_id: string | null;
          dependent_project_id: string | null;
          description: string | null;
          effect: Database["public"]["Enums"]["work_dependency_effect"];
          id: string;
          manual_state:
            | Database["public"]["Enums"]["work_dependency_manual_state"]
            | null;
          organization_id: string;
          predecessor_instruction_item_id: string | null;
          predecessor_job_id: string | null;
          predecessor_project_id: string | null;
          removed_at: string | null;
          removed_by: string | null;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "work_dependencies";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      list_client_price_conditions: {
        Args: {
          p_client_id: string;
          p_limit?: number;
          p_on_date: string;
          p_organization_id: string;
        };
        Returns: Json;
      };
      list_client_site_roles: {
        Args: { p_client_id: string; p_organization_id: string };
        Returns: {
          ends_on: string;
          holder_archived_at: string;
          holder_client_id: string;
          holder_name: string;
          id: string;
          role: string;
          site_city: string;
          site_client_id: string;
          site_client_name: string;
          site_id: string;
          site_is_active: boolean;
          site_name: string;
          site_postal_code: string;
          site_source_number: string;
          site_street: string;
          starts_on: string;
        }[];
      };
      list_customer_page:
        | {
            Args: {
              p_organization_id: string;
              p_page?: number;
              p_page_size?: number;
              p_search?: string;
            };
            Returns: Json;
          }
        | {
            Args: {
              p_archived: boolean;
              p_organization_id: string;
              p_page: number;
              p_page_size: number;
              p_search: string;
            };
            Returns: Json;
          };
      list_document_deliveries: {
        Args: {
          p_limit: number;
          p_organization_id: string;
          p_subject_id: string;
          p_subject_kind: string;
        };
        Returns: Json;
      };
      list_document_page: {
        Args: { p_filters: Json; p_organization_id: string };
        Returns: Json;
      };
      list_employee_inventory_stock: {
        Args: {
          p_organization_id: string;
          p_pages?: Json;
          p_place_page?: number;
        };
        Returns: Json;
      };
      list_equipment_page: {
        Args: {
          p_category?: string;
          p_include_archived?: boolean;
          p_organization_id: string;
          p_page?: number;
          p_page_size?: number;
          p_search?: string;
        };
        Returns: Json;
      };
      list_handover_candidate_projects: {
        Args: { p_organization_id: string };
        Returns: {
          project_id: string;
        }[];
      };
      list_installed_equipment_lineage: {
        Args: { p_equipment_ids: string[]; p_organization_id: string };
        Returns: string[];
      };
      list_installed_equipment_predecessor_events: {
        Args: {
          p_equipment_id: string;
          p_limit: number;
          p_offset: number;
          p_organization_id: string;
        };
        Returns: {
          actor_id: string;
          after_snapshot: Json;
          before_snapshot: Json | null;
          corrects_event_id: string | null;
          effective_at: string;
          equipment_id: string;
          event_type: Database["public"]["Enums"]["installed_equipment_event_type"];
          from_state:
            | Database["public"]["Enums"]["installed_equipment_state"]
            | null;
          id: string;
          idempotency_key: string;
          organization_id: string;
          reason: string | null;
          recorded_at: string;
          request_operation: string;
          site_snapshot: Json;
          to_state:
            | Database["public"]["Enums"]["installed_equipment_state"]
            | null;
        }[];
        SetofOptions: {
          from: "*";
          to: "installed_equipment_events";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      list_installed_equipment_replacement_plans: {
        Args: {
          p_equipment_id: string;
          p_limit: number;
          p_organization_id: string;
        };
        Returns: {
          next_due_date: string;
          plan_id: string;
          plan_number: string;
          plan_status: Database["public"]["Enums"]["maintenance_plan_status"];
          plan_version: number;
          template_name: string;
        }[];
      };
      list_inventory_movement_page: {
        Args: { p_organization_id: string; p_query?: Json };
        Returns: Json;
      };
      list_inventory_page: {
        Args: { p_organization_id: string; p_query?: Json };
        Returns: Json;
      };
      list_invoice_issue_attempts: {
        Args: {
          p_actor_id: string;
          p_attempt_keys: string[];
          p_organization_id: string;
        };
        Returns: {
          attempt_key: string;
          invoice_id: string;
        }[];
      };
      list_invoice_page: {
        Args: {
          p_organization_id: string;
          p_page?: number;
          p_page_size?: number;
          p_search?: string;
          p_status?: string;
        };
        Returns: Json;
      };
      list_job_entries_page: {
        Args: {
          p_is_manager: boolean;
          p_organization_id: string;
          p_queries: Json;
          p_user_id: string;
        };
        Returns: Json;
      };
      list_leistung_page: {
        Args: {
          p_on_date: string;
          p_organization_id: string;
          p_page?: number;
          p_page_size?: number;
          p_search?: string;
          p_view?: string;
        };
        Returns: Json;
      };
      list_maintenance_workspace_page: {
        Args: {
          p_coverage_page?: number;
          p_due_page?: number;
          p_due_through: string;
          p_organization_id: string;
          p_page_size?: number;
          p_plan_page?: number;
          p_search?: string;
        };
        Returns: Json;
      };
      list_offer_package_page: {
        Args: {
          p_organization_id: string;
          p_page?: number;
          p_page_size?: number;
          p_search?: string;
          p_view?: string;
        };
        Returns: Json;
      };
      list_offer_page: {
        Args: {
          p_client_id?: string;
          p_organization_id: string;
          p_page?: number;
          p_page_size?: number;
          p_search?: string;
          p_status?: string;
        };
        Returns: Json;
      };
      list_offer_revisions: {
        Args: { p_offer_id: string; p_organization_id: string };
        Returns: Json;
      };
      list_offer_text_block_page: {
        Args: {
          p_kind?: string;
          p_organization_id: string;
          p_page?: number;
          p_page_size?: number;
          p_search?: string;
          p_view?: string;
        };
        Returns: Json;
      };
      list_open_maintenance_visit_findings: {
        Args: { p_equipment_ids: string[]; p_organization_id: string };
        Returns: {
          completed_on: string;
          defects: string[];
          finding_id: string;
          fully_covered: boolean;
          job_id: string;
          maintenance_due_work_id: string;
          maintenance_plan_id: string;
          next_action: Database["public"]["Enums"]["maintenance_next_action"];
          note: string;
          owner_user_id: string;
          plan_number: string;
          recorded_at: string;
          scope_outcome: Database["public"]["Enums"]["maintenance_scope_outcome"];
          target_date: string;
        }[];
      };
      list_open_request_attention: {
        Args: { p_organization_id: string };
        Returns: {
          assigned_to: string;
          callback_due_at: string;
          callback_overdue: boolean;
          id: string;
          owner_is_manager: boolean;
          received_at: string;
          request_number: string;
          status: Database["public"]["Enums"]["request_status"];
          summary: string;
          urgency: Database["public"]["Enums"]["request_urgency"];
        }[];
      };
      list_pending_dispatch_recipients: {
        Args: { p_employee_record_id: string; p_organization_id: string };
        Returns: {
          dispatch_id: string;
          revision_id: string;
        }[];
      };
      list_problem_reports_due_for_retention: {
        Args: { p_after?: string; p_limit: number };
        Returns: {
          id: string;
          organization_id: string;
        }[];
      };
      list_profile_references: {
        Args: { p_organization_id: string; p_user_ids: string[] };
        Returns: {
          avatar_path: string;
          email: string;
          first_name: string;
          id: string;
          is_member: boolean;
          last_name: string;
        }[];
      };
      list_project_job_page: {
        Args: {
          p_is_manager: boolean;
          p_organization_id: string;
          p_page?: number;
          p_page_size?: number;
          p_project_id: string;
          p_user_id: string;
        };
        Returns: Json;
      };
      list_request_page: {
        Args: {
          p_categories?: string[];
          p_organization_id: string;
          p_page?: number;
          p_page_size?: number;
          p_search?: string;
          p_status?: string;
        };
        Returns: Json;
      };
      list_request_work_targets: {
        Args: {
          p_limit: number;
          p_organization_id: string;
          p_request_id: string;
          p_search: string;
        };
        Returns: {
          at_request_site: boolean;
          id: string;
          kind: string;
          number: string;
          site_label: string;
          title: string;
          updated_at: string;
        }[];
      };
      list_service_case_page: {
        Args: {
          p_organization_id: string;
          p_page?: number;
          p_page_size?: number;
          p_search?: string;
          p_status?: string;
        };
        Returns: Json;
      };
      list_shortened_material_lines: {
        Args: { p_line_ids: string[]; p_organization_id: string };
        Returns: string[];
      };
      list_submitted_invoices: {
        Args: { p_organization_id: string };
        Returns: {
          id: string;
          submitted_at: string;
          submitted_by_name: string;
          version: number;
        }[];
      };
      list_time_correction_history_page: {
        Args: {
          p_caller_user_id: string;
          p_organization_id: string;
          p_page?: number;
          p_page_size?: number;
          p_visibility: string;
        };
        Returns: Json;
      };
      mark_attention_notifications_read: {
        Args: {
          p_actor_id: string;
          p_markers: Json;
          p_organization_id: string;
          p_via: string;
        };
        Returns: undefined;
      };
      mark_werkflow_billing_mail_undelivered: {
        Args: { p_problem: string; p_provider_message_id: string };
        Returns: {
          delivery_problem: string;
          kind: string;
          organization_id: string;
          stripe_object_id: string;
        }[];
      };
      match_installed_equipment: {
        Args: {
          p_equipment_ids: string[];
          p_organization_id: string;
          p_search: string;
        };
        Returns: Json;
      };
      measure_ai_thread_span: {
        Args: {
          p_before: number;
          p_from: number;
          p_max_rows: number;
          p_organization_id: string;
          p_thread_id: string;
        };
        Returns: Json;
      };
      measure_handover_turnaround: {
        Args: { p_from: string; p_organization_id: string; p_to: string };
        Returns: Json;
      };
      measure_own_time_capture_share: {
        Args: { p_from: string; p_organization_id: string; p_to: string };
        Returns: Json;
      };
      measure_work_report_share: {
        Args: { p_from: string; p_organization_id: string; p_to: string };
        Returns: Json;
      };
      move_document: {
        Args: {
          p_actor_id: string;
          p_display_name: string;
          p_document_id: string;
          p_folder_id: string;
          p_organization_id: string;
        };
        Returns: {
          category: string;
          copied_from_document_id: string | null;
          created_at: string;
          current_version_number: number;
          delete_reason: string | null;
          deleted_at: string | null;
          deleted_by: string | null;
          display_name: string;
          document_date: string;
          filed_at: string | null;
          filed_by: string | null;
          folder_id: string | null;
          id: string;
          metadata: Json;
          mime_type: string | null;
          organization_id: string;
          original_file_name: string;
          retention_class:
            | Database["public"]["Enums"]["document_retention_class"]
            | null;
          retention_ends_on: string | null;
          size_bytes: number;
          source_reference: string | null;
          source_system: string | null;
          storage_bucket: string;
          storage_path: string;
          updated_at: string;
          uploaded_by: string;
        };
        SetofOptions: {
          from: "*";
          to: "documents";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      name_work_lead: {
        Args: {
          p_actor_id: string;
          p_expected_lead_id: string;
          p_job_id: string;
          p_lead_user_id: string;
          p_organization_id: string;
          p_project_id: string;
        };
        Returns: Json;
      };
      open_ids_basket: {
        Args: {
          p_actor_id: string;
          p_job_id: string;
          p_location_id: string;
          p_organization_id: string;
          p_project_id: string;
          p_supplier_id: string;
          p_token_hash: string;
          p_wholesaler_key: string;
        };
        Returns: string;
      };
      open_supplier_catalog_batch: {
        Args: {
          p_actor_id: string;
          p_content_hash: string;
          p_file_names: string[];
          p_header: Json;
          p_lines: Json;
          p_organization_id: string;
          p_rebate_groups: Json;
          p_skipped: Json;
          p_source: string;
          p_supplier_id: string;
        };
        Returns: string;
      };
      open_supplier_catalog_import: {
        Args: {
          p_actor_id: string;
          p_content_hash: string;
          p_file_names: string[];
          p_header: Json;
          p_organization_id: string;
          p_rebate_groups: Json;
          p_skipped: Json;
          p_supplier_id: string;
        };
        Returns: string;
      };
      open_time_account: {
        Args: {
          p_actor_id: string;
          p_employee_record_id: string;
          p_opened_on: string;
          p_opening_minutes: number;
          p_operation_id: string;
          p_organization_id: string;
          p_reason: string;
          p_request_hash: string;
        };
        Returns: string;
      };
      open_time_accounts: {
        Args: {
          p_actor_id: string;
          p_opened_on: string;
          p_openings: Json;
          p_organization_id: string;
          p_reason: string;
          p_request_hash: string;
        };
        Returns: number;
      };
      park_work_target: {
        Args: {
          p_actor_id: string;
          p_details: string;
          p_expected_execution_version: number;
          p_next_review_date: string;
          p_organization_id: string;
          p_reason: Database["public"]["Enums"]["work_blocker_reason"];
          p_responsible_employee_record_id: string;
          p_target_id: string;
          p_target_type: string;
        };
        Returns: string;
      };
      permanently_delete_document: {
        Args: {
          p_actor_id: string;
          p_document_id: string;
          p_organization_id: string;
        };
        Returns: string[];
      };
      plan_job_material: {
        Args: {
          p_actor_id: string;
          p_item_id: string;
          p_job_id: string;
          p_notes?: string;
          p_organization_id: string;
          p_planned_quantity: number;
          p_preferred_location_id?: string;
          p_project_id: string;
          p_source_id?: string;
          p_source_kind?: string;
        };
        Returns: string;
      };
      plan_on_call_shift: {
        Args: {
          p_actor_id: string;
          p_confirm_overlap: boolean;
          p_ends_at: string;
          p_handover_note: string;
          p_label: string;
          p_member_ids: string[];
          p_organization_id: string;
          p_shift_id: string;
          p_starts_at: string;
        };
        Returns: Json;
      };
      prepare_time_period: {
        Args: {
          p_actor_id: string;
          p_daily_results: Json;
          p_employee_results: Json;
          p_findings: Json;
          p_operation_id: string;
          p_organization_id: string;
          p_period_end_date: string;
          p_period_start_date: string;
          p_request_hash: string;
          p_source_fingerprint: string;
          p_sources: Json;
        };
        Returns: string;
      };
      prepare_time_period_p1_23_base: {
        Args: {
          p_actor_id: string;
          p_daily_results: Json;
          p_employee_results: Json;
          p_findings: Json;
          p_operation_id: string;
          p_organization_id: string;
          p_period_end_date: string;
          p_period_start_date: string;
          p_request_hash: string;
          p_source_fingerprint: string;
          p_sources: Json;
        };
        Returns: string;
      };
      preview_inventory_import:
        | {
            Args: {
              p_actor_id: string;
              p_column_mapping: Json;
              p_content_hash: string;
              p_file_name: string;
              p_mode: string;
              p_organization_id: string;
              p_rows: Json;
            };
            Returns: Json;
          }
        | {
            Args: {
              p_actor_id: string;
              p_column_mapping: Json;
              p_content_hash: string;
              p_file_name: string;
              p_mode: string;
              p_organization_id: string;
              p_rows: Json;
              p_with_prices: boolean;
            };
            Returns: Json;
          };
      preview_supplier_catalog_import: {
        Args: {
          p_actor_id: string;
          p_import_id: string;
          p_organization_id: string;
        };
        Returns: Json;
      };
      preview_supplier_catalog_import_prices: {
        Args: {
          p_actor_id: string;
          p_import_id: string;
          p_organization_id: string;
          p_rebates: Json;
        };
        Returns: Json;
      };
      promote_client_request_caller: {
        Args: {
          p_actor_id: string;
          p_attempt_key?: string;
          p_client_type: Database["public"]["Enums"]["client_type"];
          p_name: string;
          p_organization_id: string;
          p_request_id: string;
        };
        Returns: {
          assigned_to: string | null;
          attempt_key: string | null;
          callback_due_at: string | null;
          caller_address: string | null;
          caller_email: string | null;
          caller_name: string | null;
          caller_phone: string | null;
          category: Database["public"]["Enums"]["request_category"];
          client_id: string | null;
          closed_at: string | null;
          closed_by: string | null;
          closed_note: string | null;
          closed_reason:
            | Database["public"]["Enums"]["request_close_reason"]
            | null;
          contact_id: string | null;
          converted_at: string | null;
          converted_by: string | null;
          converted_job_id: string | null;
          converted_offer_id: string | null;
          converted_project_id: string | null;
          created_at: string;
          created_by: string | null;
          details: string | null;
          equipment_id: string | null;
          id: string;
          organization_id: string;
          received_at: string;
          request_number: string | null;
          site_id: string | null;
          source: Database["public"]["Enums"]["request_source"];
          status: Database["public"]["Enums"]["request_status"];
          summary: string;
          updated_at: string;
          urgency: Database["public"]["Enums"]["request_urgency"];
        };
        SetofOptions: {
          from: "*";
          to: "client_requests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      propose_organization_memory: {
        Args: {
          p_call_key: string;
          p_change: Json;
          p_document: Database["public"]["Enums"]["ai_memory_document"];
          p_organization_id: string;
          p_thread_id: string;
          p_user_id: string;
        };
        Returns: string;
      };
      propose_site_access: {
        Args: {
          p_access_notes: string;
          p_actor_id: string;
          p_contact_name: string;
          p_contact_note: string;
          p_contact_phone: string;
          p_job_id: string;
          p_organization_id: string;
          p_site_id: string;
        };
        Returns: {
          access_notes: string | null;
          applied_access_notes: boolean;
          applied_contact_id: string | null;
          client_id: string;
          contact_name: string | null;
          contact_note: string | null;
          contact_phone: string | null;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          id: string;
          job_id: string;
          organization_id: string;
          proposed_at: string;
          proposed_by: string | null;
          rejection_reason: string | null;
          revision: number;
          site_id: string;
          status: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "site_access_proposals";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      publish_personnel_onboarding_template: {
        Args: {
          p_actor_id: string;
          p_description: string;
          p_expected_version: number;
          p_items: Json;
          p_name: string;
          p_operation_id: string;
          p_organization_id: string;
          p_request_hash: string;
          p_template_id: string;
        };
        Returns: string;
      };
      publish_personnel_onboarding_template_base: {
        Args: {
          p_actor_id: string;
          p_description: string;
          p_expected_version: number;
          p_items: Json;
          p_name: string;
          p_operation_id: string;
          p_organization_id: string;
          p_request_hash: string;
          p_template_id: string;
        };
        Returns: string;
      };
      publish_work_template: {
        Args: {
          p_actor_id: string;
          p_organization_id: string;
          p_template_id: string;
        };
        Returns: string;
      };
      queue_storage_purge: {
        Args: { p_organization_id: string; p_paths: string[] };
        Returns: undefined;
      };
      read_ai_answer_status: {
        Args: {
          p_item_id: string;
          p_organization_id: string;
          p_user_id: string;
        };
        Returns: Database["public"]["Enums"]["ai_thread_item_status"];
      };
      read_ai_card: {
        Args: {
          p_approval_ids: string[];
          p_organization_id: string;
          p_thread_id: string;
          p_user_id: string;
        };
        Returns: Json;
      };
      read_inventory_item_prices_on_day: {
        Args: {
          p_item_ids: string[];
          p_on_date: string;
          p_organization_id: string;
        };
        Returns: {
          item_id: string;
          purchase_amount_cents: number;
          purchase_price_id: string;
          purchase_price_quantity: number;
          purchase_source: string;
          purchase_valid_from: string;
          sale_amount_cents: number;
          sale_price_id: string;
          sale_price_quantity: number;
          sale_source: string;
          sale_valid_from: string;
          tax_rate_basis_points: number;
          unit: string;
        }[];
      };
      read_inventory_open_material_demand: {
        Args: { p_item_ids?: string[]; p_organization_id: string };
        Returns: {
          item_id: string;
          quantity: number;
          unreserved_quantity: number;
        }[];
      };
      read_inventory_stock_count: {
        Args: { p_organization_id: string; p_stock_count_id: string };
        Returns: Json;
      };
      read_maintenance_billing_page: {
        Args: {
          p_include_rows?: boolean;
          p_organization_id: string;
          p_page: number;
          p_page_size: number;
          p_search: string;
          p_settled: boolean;
        };
        Returns: Json;
      };
      read_maintenance_workspace_page: {
        Args: {
          p_coverage_page: number;
          p_due_page: number;
          p_due_through: string;
          p_organization_id: string;
          p_overdue_only: boolean;
          p_page_size: number;
          p_plan_page: number;
          p_search: string;
          p_today: string;
        };
        Returns: Json;
      };
      read_manager_attention_sets: {
        Args: { p_limit: number; p_organization_id: string };
        Returns: Json;
      };
      read_office_attention_sets: {
        Args: { p_limit: number; p_organization_id: string; p_user_id: string };
        Returns: Json;
      };
      read_on_call_coverage: {
        Args: {
          p_as_of: string;
          p_from: string;
          p_organization_id: string;
          p_until: string;
        };
        Returns: {
          ends_at: string;
          member_ids: string[];
          shift_id: string;
          starts_at: string;
        }[];
      };
      read_on_call_shifts: {
        Args: {
          p_for_office: boolean;
          p_from: string;
          p_organization_id: string;
          p_until: string;
        };
        Returns: Json;
      };
      read_open_absences: {
        Args: { p_organization_id: string; p_today: string };
        Returns: Json;
      };
      read_organization_export_page: {
        Args: {
          p_after: Json;
          p_limit: number;
          p_organization_id: string;
          p_table: string;
        };
        Returns: Json;
      };
      read_organization_export_page_with_invoice_delivery: {
        Args: {
          p_after: Json;
          p_limit: number;
          p_organization_id: string;
          p_table: string;
        };
        Returns: Json;
      };
      read_time_correction_applications: {
        Args: {
          p_from?: string;
          p_organization_id: string;
          p_to?: string;
          p_user_ids?: string[];
        };
        Returns: {
          applied_at: string;
          applied_by: string;
          applied_snapshot: Json;
          before_snapshot: Json;
          id: string;
          operation_id: string;
          organization_id: string;
          previous_application_id: string | null;
          request_id: string;
          responsibility_snapshot: Json;
          revision: number;
          source_fingerprint: string;
        }[];
        SetofOptions: {
          from: "*";
          to: "time_correction_applications";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      read_weekly_outcome_numbers: {
        Args: {
          p_organization_id: string;
          p_today: string;
          p_week_count: number;
        };
        Returns: Json;
      };
      read_work_lead_scope: {
        Args: { p_organization_id: string; p_user_id: string };
        Returns: Json;
      };
      receive_ids_basket: {
        Args: {
          p_failure: string;
          p_header: Json;
          p_lines: Json;
          p_return_flag_missing: boolean;
          p_return_kind: string;
          p_token_hash: string;
        };
        Returns: Json;
      };
      record_ai_approval: {
        Args: {
          p_arguments: Json;
          p_body: Json;
          p_item_key: string;
          p_ledger_key: string;
          p_model_id: string;
          p_organization_id: string;
          p_outcome: string;
          p_prompt_version: string;
          p_run_id: string;
          p_tool_call_id: string;
          p_tool_name: string;
          p_user_id: string;
        };
        Returns: Json;
      };
      record_ai_run_attempt: {
        Args: {
          p_cache_read_tokens: number;
          p_cache_write_tokens: number;
          p_cost_micro_usd: number;
          p_idempotency_key: string;
          p_input_tokens: number;
          p_model_id: string;
          p_organization_id: string;
          p_outcome: string;
          p_output_tokens: number;
          p_prompt_version: string;
          p_run_id: string;
        };
        Returns: string;
      };
      record_ai_tool_item: {
        Args: {
          p_body: Json;
          p_detail?: Json;
          p_item_key: string;
          p_kind: Database["public"]["Enums"]["ai_thread_item_kind"];
          p_ledger_key?: string;
          p_model_id?: string;
          p_organization_id: string;
          p_outcome?: string;
          p_prompt_version?: string;
          p_run_id: string;
          p_status: Database["public"]["Enums"]["ai_thread_item_status"];
          p_user_id: string;
        };
        Returns: number;
      };
      record_client_communication_exception: {
        Args: {
          p_actor_id: string;
          p_channel: string;
          p_client_id: string;
          p_contact_id: string;
          p_organization_id: string;
          p_purpose: string;
          p_reason: string;
          p_warnings: Json;
        };
        Returns: string;
      };
      record_client_price_condition: {
        Args: {
          p_actor_id: string;
          p_anfahrt_discount_tenths: number;
          p_arbeit_discount_tenths: number;
          p_attempt_key: string;
          p_client_id: string;
          p_expected_version: number;
          p_leistung_prices: Json;
          p_material_discount_tenths: number;
          p_organization_id: string;
          p_valid_from: string;
        };
        Returns: Json;
      };
      record_customer_commitment: {
        Args: {
          p_actor_id: string;
          p_committed_date: string;
          p_contact_id?: string;
          p_occurrence_id: string;
          p_organization_id: string;
          p_source?: Database["public"]["Enums"]["customer_commitment_source"];
          p_window_end_time?: string;
          p_window_start_time?: string;
        };
        Returns: string;
      };
      record_field_sync_verdicts: {
        Args: {
          p_actor_id: string;
          p_organization_id: string;
          p_verdicts: Json;
        };
        Returns: undefined;
      };
      record_inventory_movement: {
        Args: {
          p_actor_id: string;
          p_import_batch_id?: string;
          p_item_id: string;
          p_job_id?: string;
          p_job_material_line_id?: string;
          p_location_id: string;
          p_movement_type: string;
          p_operation_id?: string;
          p_organization_id: string;
          p_project_id?: string;
          p_quantity_delta: number;
          p_reason?: string;
        };
        Returns: {
          movement_id: string;
          quantity_after: number;
          quantity_before: number;
        }[];
      };
      record_job_material_use: {
        Args: {
          p_actor_id: string;
          p_corrects_event_id?: string;
          p_job_material_line_id: string;
          p_note?: string;
          p_operation_id?: string;
          p_organization_id: string;
          p_quantity: number;
        };
        Returns: number;
      };
      record_job_visit_outcome: {
        Args: {
          p_actor_id: string;
          p_captured_at: string;
          p_job_id: string;
          p_not_possible_reason: string;
          p_note: string;
          p_open_point: string;
          p_operation_id: string;
          p_organization_id: string;
          p_outcome: string;
        };
        Returns: Json;
      };
      record_maintenance_billing_decision: {
        Args: {
          p_actor_id: string;
          p_billing_day?: string;
          p_idempotency_key: string;
          p_invoice_number?: string;
          p_job_id: string;
          p_kind: string;
          p_organization_id: string;
          p_reason?: string;
          p_reverses_id?: string;
        };
        Returns: string;
      };
      record_maintenance_visit_missed: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
          p_maintenance_due_work_id: string;
          p_missed_reason: Database["public"]["Enums"]["maintenance_missed_visit_reason"];
          p_note: string;
          p_organization_id: string;
        };
        Returns: {
          completed_on: string | null;
          created_at: string;
          created_by: string;
          due_date: string;
          exception_reason: string | null;
          id: string;
          job_id: string | null;
          maintenance_plan_id: string;
          maintenance_plan_revision_id: string;
          next_due_date: string | null;
          organization_id: string;
          original_due_date: string;
          planning_occurrence_id: string | null;
          return_for_due_work_id: string | null;
          scope_outcome:
            | Database["public"]["Enums"]["maintenance_scope_outcome"]
            | null;
          status: Database["public"]["Enums"]["maintenance_due_status"];
          updated_at: string;
          updated_by: string;
          version: number;
          window_end_date: string;
          window_start_date: string;
        };
        SetofOptions: {
          from: "*";
          to: "maintenance_due_work";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      record_manual_delivery: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_document_id: string;
          p_note: string;
          p_organization_id: string;
          p_subject_id: string;
          p_subject_kind: string;
        };
        Returns: string;
      };
      record_organization_export_download: {
        Args: {
          p_actor_id: string;
          p_organization_id: string;
          p_part_id: string;
        };
        Returns: Json;
      };
      record_problem_report_opening: {
        Args: {
          p_actor_id: string;
          p_file_id: string;
          p_organization_id: string;
          p_report_id: string;
          p_support_ids: string[];
        };
        Returns: undefined;
      };
      record_problem_report_scrub:
        | {
            Args: {
              p_organization_id: string;
              p_report_id: string;
              p_scrubbed_context: Json;
              p_scrubbed_description: string;
            };
            Returns: string;
          }
        | {
            Args: {
              p_organization_id: string;
              p_report_id: string;
              p_scrub_version: number;
              p_scrubbed_context: Json;
              p_scrubbed_description: string;
            };
            Returns: string;
          };
      record_resend_webhook_event: {
        Args: {
          p_event_type: string;
          p_ledger: string;
          p_occurred_at: string;
          p_provider_message_id: string;
          p_svix_id: string;
        };
        Returns: boolean;
      };
      record_werkflow_billing_mail_attempt: {
        Args: { p_mail_id: string; p_organization_id: string };
        Returns: boolean;
      };
      record_werkflow_refund_failure: {
        Args: {
          p_organization_id: string;
          p_stripe_payment_intent_id: string;
          p_stripe_refund_id: string;
          p_stripe_subscription_id: string;
        };
        Returns: boolean;
      };
      record_werkflow_subscription_state: {
        Args: {
          p_cancel_at_period_end: boolean;
          p_cancellation_reason?: string;
          p_current_period_end?: string;
          p_organization_id: string;
          p_read_at: string;
          p_refuse_as_duplicate?: boolean;
          p_status: string;
          p_stripe_customer_id: string;
          p_stripe_subscription_id: string;
        };
        Returns: string;
      };
      record_work_artifact_action: {
        Args: {
          p_action_id: string;
          p_action_type: Database["public"]["Enums"]["work_artifact_action_type"];
          p_actor_id: string;
          p_artifact_id: string;
          p_comment: string;
          p_customer_context: Json;
          p_expected_version: number;
          p_organization_id: string;
          p_reason: string;
          p_responsibility_snapshot: Json;
          p_revision_id: string;
          p_signature_document_id: string;
        };
        Returns: Json;
      };
      record_work_artifact_action_p1_17_inner: {
        Args: {
          p_action_id: string;
          p_action_type: Database["public"]["Enums"]["work_artifact_action_type"];
          p_actor_id: string;
          p_artifact_id: string;
          p_comment: string;
          p_customer_context: Json;
          p_expected_version: number;
          p_organization_id: string;
          p_reason: string;
          p_responsibility_snapshot: Json;
          p_revision_id: string;
          p_signature_document_id: string;
        };
        Returns: Json;
      };
      record_work_artifact_customer_decision: {
        Args: {
          p_actor_id: string;
          p_artifact_id: string;
          p_customer_context: Json;
          p_decision: Database["public"]["Enums"]["work_artifact_action_type"];
          p_decision_action_id: string;
          p_expected_version: number;
          p_organization_id: string;
          p_reason: string;
          p_revision_id: string;
          p_signature_action_id: string;
          p_signature_document_id: string;
        };
        Returns: Json;
      };
      record_work_artifact_customer_decision_operation: {
        Args: {
          p_actor_id: string;
          p_artifact_id: string;
          p_customer_context: Json;
          p_decision: Database["public"]["Enums"]["work_artifact_action_type"];
          p_operation_id: string;
          p_organization_id: string;
          p_reason: string;
          p_revision_id: string;
          p_signature_action_id: string;
          p_signature_document_id: string;
        };
        Returns: Json;
      };
      record_work_charging_basis: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_expected_version: number;
          p_fixed_price_cents?: number;
          p_fixed_price_text?: string;
          p_kind: string;
          p_note: string;
          p_order_channel: string;
          p_ordered_by_name: string;
          p_ordered_on: string;
          p_organization_id: string;
          p_pricing?: Json;
          p_reason?: string;
          p_skonto_tiers?: Json;
          p_work_id: string;
          p_work_kind: string;
        };
        Returns: Json;
      };
      redeem_organization_invite_for_user: {
        Args: { p_invite_code: string; p_user_id: string };
        Returns: {
          already_member: boolean;
          org_id: string;
          org_name: string;
        }[];
      };
      register_ai_thread_file: {
        Args: {
          p_file_id: string;
          p_file_name: string;
          p_max_unattached: number;
          p_mime_type: string;
          p_organization_id: string;
          p_page_count: number;
          p_size_bytes: number;
          p_storage_path: string;
          p_user_id: string;
        };
        Returns: undefined;
      };
      register_invoice_original: {
        Args: {
          p_actor_id: string;
          p_content_hash: string;
          p_document_id: string;
          p_file_name: string;
          p_invoice_id: string;
          p_organization_id: string;
          p_size_bytes: number;
          p_storage_path: string;
        };
        Returns: Json;
      };
      register_maintenance_service_report: {
        Args: {
          p_actor_id: string;
          p_content_hash?: string;
          p_document_id: string;
          p_file_name: string;
          p_maintenance_due_work_id: string;
          p_organization_id: string;
          p_replaces_report_id: string;
          p_report_id: string;
          p_size_bytes: number;
          p_storage_path: string;
        };
        Returns: Json;
      };
      register_problem_report_file: {
        Args: {
          p_actor_id: string;
          p_file_id: string;
          p_file_name: string;
          p_kind: string;
          p_max_attachments: number;
          p_mime_type: string;
          p_organization_id: string;
          p_report_id: string;
          p_size_bytes: number;
          p_storage_path: string;
        };
        Returns: undefined;
      };
      reject_site_access_proposal: {
        Args: {
          p_actor_id: string;
          p_organization_id: string;
          p_proposal_id: string;
          p_reason: string;
          p_revision: number;
        };
        Returns: {
          access_notes: string | null;
          applied_access_notes: boolean;
          applied_contact_id: string | null;
          client_id: string;
          contact_name: string | null;
          contact_note: string | null;
          contact_phone: string | null;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          id: string;
          job_id: string;
          organization_id: string;
          proposed_at: string;
          proposed_by: string | null;
          rejection_reason: string | null;
          revision: number;
          site_id: string;
          status: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "site_access_proposals";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      release_work_handover: {
        Args: {
          p_actor_id: string;
          p_content_hash: string;
          p_document_id: string;
          p_document_link_id: string;
          p_expected_execution_version: number;
          p_expected_gate_fingerprint: string;
          p_expected_package_version: number;
          p_file_name: string;
          p_handover_reason: string;
          p_item_payloads: Json;
          p_material_summary: Json;
          p_organization_id: string;
          p_override_gates: boolean;
          p_override_reason: string;
          p_package_id: string;
          p_release_id: string;
          p_renderer_version: string;
          p_request_id: string;
          p_responsibility_snapshot: Json;
          p_size_bytes: number;
          p_storage_path: string;
          p_target_snapshot: Json;
          p_time_summary: Json;
          p_unassessed_facts: Json;
        };
        Returns: Json;
      };
      release_work_handover_p1_17_inner: {
        Args: {
          p_actor_id: string;
          p_content_hash: string;
          p_document_id: string;
          p_document_link_id: string;
          p_expected_execution_version: number;
          p_expected_gate_fingerprint: string;
          p_expected_package_version: number;
          p_file_name: string;
          p_handover_reason: string;
          p_item_payloads: Json;
          p_material_summary: Json;
          p_organization_id: string;
          p_override_gates: boolean;
          p_override_reason: string;
          p_package_id: string;
          p_release_id: string;
          p_renderer_version: string;
          p_request_id: string;
          p_responsibility_snapshot: Json;
          p_size_bytes: number;
          p_storage_path: string;
          p_target_snapshot: Json;
          p_time_summary: Json;
          p_unassessed_facts: Json;
        };
        Returns: Json;
      };
      remove_instruction_evidence_fulfillment: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_fulfillment_id: string;
          p_organization_id: string;
          p_reason: string;
        };
        Returns: {
          artifact_revision_id: string | null;
          created_at: string;
          created_by: string;
          document_id: string | null;
          evidence_requirement_id: string;
          id: string;
          note: string | null;
          organization_id: string;
          removal_reason: string | null;
          removed_at: string | null;
          removed_by: string | null;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "job_instruction_item_evidence_fulfillments";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      remove_inventory_item_supplier: {
        Args: {
          p_actor_id: string;
          p_organization_id: string;
          p_reference_id: string;
        };
        Returns: undefined;
      };
      remove_job_material_line: {
        Args: {
          p_actor_id: string;
          p_line_id: string;
          p_organization_id: string;
        };
        Returns: string;
      };
      remove_member_with_time_capture: {
        Args: {
          p_actor_id: string;
          p_operation_id: string;
          p_organization_id: string;
          p_target_user_id: string;
        };
        Returns: boolean;
      };
      remove_work_dependency: {
        Args: {
          p_actor_id: string;
          p_dependency_id: string;
          p_expected_version: number;
          p_organization_id: string;
          p_reason: string;
        };
        Returns: number;
      };
      rename_document: {
        Args: {
          p_actor_id: string;
          p_display_name: string;
          p_document_id: string;
          p_organization_id: string;
        };
        Returns: {
          category: string;
          copied_from_document_id: string | null;
          created_at: string;
          current_version_number: number;
          delete_reason: string | null;
          deleted_at: string | null;
          deleted_by: string | null;
          display_name: string;
          document_date: string;
          filed_at: string | null;
          filed_by: string | null;
          folder_id: string | null;
          id: string;
          metadata: Json;
          mime_type: string | null;
          organization_id: string;
          original_file_name: string;
          retention_class:
            | Database["public"]["Enums"]["document_retention_class"]
            | null;
          retention_ends_on: string | null;
          size_bytes: number;
          source_reference: string | null;
          source_system: string | null;
          storage_bucket: string;
          storage_path: string;
          updated_at: string;
          uploaded_by: string;
        };
        SetofOptions: {
          from: "*";
          to: "documents";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      renew_employee_capability: {
        Args: {
          p_actor_id: string;
          p_capability_id: string;
          p_confirmation_status: string;
          p_employee_record_id: string;
          p_evidence_state: string;
          p_issuer: string;
          p_operational_note: string;
          p_organization_id: string;
          p_renewal_due_date: string;
          p_supersedes_id: string;
          p_valid_from: string;
          p_valid_until: string;
        };
        Returns: string;
      };
      reopen_client_request: {
        Args: {
          p_actor_id: string;
          p_organization_id: string;
          p_request_id: string;
        };
        Returns: {
          assigned_to: string | null;
          attempt_key: string | null;
          callback_due_at: string | null;
          caller_address: string | null;
          caller_email: string | null;
          caller_name: string | null;
          caller_phone: string | null;
          category: Database["public"]["Enums"]["request_category"];
          client_id: string | null;
          closed_at: string | null;
          closed_by: string | null;
          closed_note: string | null;
          closed_reason:
            | Database["public"]["Enums"]["request_close_reason"]
            | null;
          contact_id: string | null;
          converted_at: string | null;
          converted_by: string | null;
          converted_job_id: string | null;
          converted_offer_id: string | null;
          converted_project_id: string | null;
          created_at: string;
          created_by: string | null;
          details: string | null;
          equipment_id: string | null;
          id: string;
          organization_id: string;
          received_at: string;
          request_number: string | null;
          site_id: string | null;
          source: Database["public"]["Enums"]["request_source"];
          status: Database["public"]["Enums"]["request_status"];
          summary: string;
          updated_at: string;
          urgency: Database["public"]["Enums"]["request_urgency"];
        };
        SetofOptions: {
          from: "*";
          to: "client_requests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      reopen_time_period: {
        Args: {
          p_actor_id: string;
          p_operation_id: string;
          p_organization_id: string;
          p_period_id: string;
          p_reason: string;
          p_request_hash: string;
        };
        Returns: string;
      };
      reopen_time_period_p1_23_base: {
        Args: {
          p_actor_id: string;
          p_operation_id: string;
          p_organization_id: string;
          p_period_id: string;
          p_reason: string;
          p_request_hash: string;
        };
        Returns: string;
      };
      reorder_instruction_items: {
        Args: {
          p_item_ids: string[];
          p_job_id: string;
          p_organization_id: string;
          p_project_id: string;
        };
        Returns: undefined;
      };
      replace_company_document_file: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_expected_following_storage_path: string;
          p_expected_storage_path: string;
          p_kind: string;
          p_mime_type: string;
          p_organization_id: string;
          p_size_bytes: number;
          p_storage_path: string;
        };
        Returns: undefined;
      };
      replace_installed_equipment:
        | {
            Args: {
              p_actor_id: string;
              p_effective_at: string;
              p_expected_version: number;
              p_idempotency_key: string;
              p_organization_id: string;
              p_predecessor_id: string;
              p_reason: string;
              p_successor_id: string;
              p_successor_payload: Json;
            };
            Returns: {
              archive_reason: string | null;
              archived_at: string | null;
              archived_by: string | null;
              category: Database["public"]["Enums"]["installed_equipment_category"];
              client_id: string;
              commissioning_date: string | null;
              created_at: string;
              created_by: string;
              equipment_number: string;
              id: string;
              installation_date: string | null;
              location_detail: string | null;
              manufacturer: string | null;
              model: string | null;
              name: string;
              organization_id: string;
              parent_equipment_id: string | null;
              predecessor_equipment_id: string | null;
              site_id: string;
              source_number: string | null;
              state: Database["public"]["Enums"]["installed_equipment_state"];
              subtype:
                | Database["public"]["Enums"]["installed_equipment_subtype"]
                | null;
              technical_notes: string | null;
              updated_at: string;
              updated_by: string;
              version: number;
              void_reason: string | null;
              voided_at: string | null;
              voided_by: string | null;
              warranty_basis: string | null;
              warranty_end_date: string | null;
              warranty_provider: string | null;
              warranty_start_date: string | null;
            };
            SetofOptions: {
              from: "*";
              to: "installed_equipment";
              isOneToOne: true;
              isSetofReturn: false;
            };
          }
        | {
            Args: {
              p_actor_id: string;
              p_carry_over: Json;
              p_effective_at: string;
              p_expected_version: number;
              p_idempotency_key: string;
              p_organization_id: string;
              p_predecessor_id: string;
              p_reason: string;
              p_successor_id: string;
              p_successor_payload: Json;
            };
            Returns: {
              archive_reason: string | null;
              archived_at: string | null;
              archived_by: string | null;
              category: Database["public"]["Enums"]["installed_equipment_category"];
              client_id: string;
              commissioning_date: string | null;
              created_at: string;
              created_by: string;
              equipment_number: string;
              id: string;
              installation_date: string | null;
              location_detail: string | null;
              manufacturer: string | null;
              model: string | null;
              name: string;
              organization_id: string;
              parent_equipment_id: string | null;
              predecessor_equipment_id: string | null;
              site_id: string;
              source_number: string | null;
              state: Database["public"]["Enums"]["installed_equipment_state"];
              subtype:
                | Database["public"]["Enums"]["installed_equipment_subtype"]
                | null;
              technical_notes: string | null;
              updated_at: string;
              updated_by: string;
              version: number;
              void_reason: string | null;
              voided_at: string | null;
              voided_by: string | null;
              warranty_basis: string | null;
              warranty_end_date: string | null;
              warranty_provider: string | null;
              warranty_start_date: string | null;
            };
            SetofOptions: {
              from: "*";
              to: "installed_equipment";
              isOneToOne: true;
              isSetofReturn: false;
            };
          };
      replace_job_assignments_with_assessment: {
        Args: {
          p_actor_id: string;
          p_assessed_for_date: string;
          p_coverage_fingerprint: string;
          p_coverage_snapshot: Json;
          p_job_id: string;
          p_organization_id: string;
          p_override_reason: string;
          p_record_assessment: boolean;
          p_requirements_snapshot: Json;
          p_selected_employee_record_ids: string[];
          p_selected_user_ids: string[];
          p_team_source_id: string;
        };
        Returns: undefined;
      };
      replace_job_assignments_with_visit_assessment: {
        Args: {
          p_actor_id: string;
          p_assessed_for_date: string;
          p_capacity_fingerprint: string;
          p_capacity_snapshot: Json;
          p_coverage_fingerprint: string;
          p_coverage_snapshot: Json;
          p_expected_user_ids: string[];
          p_job_id: string;
          p_organization_id: string;
          p_override_reason: string;
          p_planning_override_reason: string;
          p_qualification_fingerprint: string;
          p_qualification_snapshot: Json;
          p_record_assessment: boolean;
          p_requirements_snapshot: Json;
          p_selected_employee_record_ids: string[];
          p_selected_user_ids: string[];
          p_team_source_id: string;
          p_visit_id: string;
          p_visit_version: number;
        };
        Returns: undefined;
      };
      replace_job_capability_requirements: {
        Args: {
          p_actor_id: string;
          p_capability_ids: string[];
          p_job_id: string;
          p_organization_id: string;
          p_require_confirmations: boolean[];
        };
        Returns: undefined;
      };
      replace_project_capability_requirements_checked: {
        Args: {
          p_actor_id: string;
          p_capability_ids: string[];
          p_expected_capability_ids: string[];
          p_expected_require_confirmations: boolean[];
          p_organization_id: string;
          p_project_id: string;
          p_require_confirmations: boolean[];
        };
        Returns: undefined;
      };
      request_document_delivery: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_document_id: string;
          p_email_subject: string;
          p_from_header: string;
          p_message_text: string;
          p_organization_id: string;
          p_recipient_email: string;
          p_reply_to: string;
          p_sender_name: string;
          p_subject_id: string;
          p_subject_kind: string;
        };
        Returns: Json;
      };
      reschedule_planning_series: {
        Args: {
          p_actor_id: string;
          p_assignments: Json;
          p_capacity_fingerprint: string;
          p_capacity_snapshot: Json;
          p_expected_version: number;
          p_occurrence_id: string;
          p_occurrences: Json;
          p_organization_id: string;
          p_override_reason?: string;
          p_qualification_fingerprint: string;
          p_qualification_snapshot: Json;
          p_scope: string;
          p_series: Json;
        };
        Returns: string[];
      };
      reserve_ai_run: {
        Args: {
          p_idempotency_key: string;
          p_organization_id: string;
          p_reserve_micro_usd: number;
          p_thread_id: string;
          p_user_id: string;
        };
        Returns: {
          run_id: string;
          verdict: string;
        }[];
      };
      reserve_payroll_export: {
        Args: {
          p_actor_id: string;
          p_content_fingerprint: string;
          p_generator_version: string;
          p_mapping_version_id: string;
          p_operation_id: string;
          p_organization_id: string;
          p_period_id: string;
          p_request_hash: string;
          p_supersedes_export_id: string;
        };
        Returns: string;
      };
      reserve_work_artifact_revision_signature_upload: {
        Args: {
          p_actor_id: string;
          p_artifact_id: string;
          p_document_id: string;
          p_organization_id: string;
          p_revision_id: string;
        };
        Returns: undefined;
      };
      reserve_work_artifact_signature_upload: {
        Args: {
          p_actor_id: string;
          p_artifact_id: string;
          p_document_id: string;
          p_organization_id: string;
        };
        Returns: undefined;
      };
      resolve_planning_dispatch_challenge: {
        Args: {
          p_acknowledgement_id: string;
          p_actor_id: string;
          p_organization_id: string;
          p_resolution_reason: string;
        };
        Returns: undefined;
      };
      restore_document: {
        Args: {
          p_actor_id: string;
          p_display_name: string;
          p_document_id: string;
          p_organization_id: string;
        };
        Returns: undefined;
      };
      retire_capability_definition: {
        Args: {
          p_actor_id: string;
          p_capability_id: string;
          p_organization_id: string;
        };
        Returns: undefined;
      };
      retry_document_delivery: {
        Args: {
          p_actor_id: string;
          p_delivery_id: string;
          p_expected_attempt: number;
          p_organization_id: string;
        };
        Returns: Json;
      };
      return_invoice: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_expected_version: number;
          p_invoice_id: string;
          p_note: string;
          p_organization_id: string;
        };
        Returns: number;
      };
      return_work_handover_for_correction: {
        Args: {
          p_actor_id: string;
          p_expected_execution_version: number;
          p_expected_package_version: number;
          p_organization_id: string;
          p_package_id: string;
          p_reason: string;
          p_request_id: string;
        };
        Returns: Json;
      };
      return_work_handover_for_correction_p1_17_inner: {
        Args: {
          p_actor_id: string;
          p_expected_execution_version: number;
          p_expected_package_version: number;
          p_organization_id: string;
          p_package_id: string;
          p_reason: string;
          p_request_id: string;
        };
        Returns: Json;
      };
      reverse_maintenance_billing_decision: {
        Args: {
          p_actor_id: string;
          p_decision_id: string;
          p_idempotency_key: string;
          p_job_id: string;
          p_organization_id: string;
          p_reason: string;
        };
        Returns: string;
      };
      review_inventory_stock_count: {
        Args: {
          p_actor_id: string;
          p_organization_id: string;
          p_stock_count_id: string;
        };
        Returns: number;
      };
      review_time_entries: {
        Args: {
          p_actor_id: string;
          p_authorized_user_ids: string[];
          p_decision: string;
          p_entry_ids: string[];
          p_organization_id: string;
        };
        Returns: number;
      };
      revise_maintenance_plan: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
          p_maintenance_plan_id: string;
          p_organization_id: string;
          p_payload: Json;
          p_reason: string;
          p_revision_id: string;
        };
        Returns: {
          archived_at: string | null;
          archived_by: string | null;
          client_id: string;
          created_at: string;
          created_by: string;
          current_revision_id: string | null;
          generation_through_date: string | null;
          id: string;
          maintenance_coverage_id: string | null;
          organization_id: string;
          plan_number: string;
          site_id: string;
          status: Database["public"]["Enums"]["maintenance_plan_status"];
          updated_at: string;
          updated_by: string;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "maintenance_plans";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      revise_maintenance_plan_with_due_work: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
          p_maintenance_plan_id: string;
          p_organization_id: string;
          p_payload: Json;
          p_reason: string;
          p_revision_id: string;
          p_through_date: string;
        };
        Returns: {
          archived_at: string | null;
          archived_by: string | null;
          client_id: string;
          created_at: string;
          created_by: string;
          current_revision_id: string | null;
          generation_through_date: string | null;
          id: string;
          maintenance_coverage_id: string | null;
          organization_id: string;
          plan_number: string;
          site_id: string;
          status: Database["public"]["Enums"]["maintenance_plan_status"];
          updated_at: string;
          updated_by: string;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "maintenance_plans";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      revise_time_correction_request: {
        Args: {
          p_actor_id: string;
          p_before_snapshot: Json;
          p_expected_revision: number;
          p_operation_id: string;
          p_proposed_snapshot: Json;
          p_reason: string;
          p_request_id: string;
          p_source_fingerprint: string;
          p_source_scope_key: string;
          p_sources: Json;
        };
        Returns: Json;
      };
      save_ai_offer_draft: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_expected_content_version: number;
          p_item_key: string;
          p_offer_id: string;
          p_organization_id: string;
          p_sections: Json;
          p_thread_id: string;
          p_totals: Json;
        };
        Returns: Json;
      };
      save_billing_step: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_corrects_step_id: string;
          p_expected_steps: number;
          p_kind: string;
          p_organization_id: string;
          p_positions: Json;
          p_time_revision?: number;
          p_work_id: string;
        };
        Returns: Json;
      };
      save_client_communication_settings: {
        Args: {
          p_accessibility_note: string;
          p_actor_id: string;
          p_client_id: string;
          p_contact_time_note: string;
          p_do_not_contact_instruction: string;
          p_language_note: string;
          p_organization_id: string;
          p_preferred_channel: string;
          p_preferred_contact_id: string;
          p_source_note: string;
        };
        Returns: {
          accessibility_note: string | null;
          client_id: string;
          contact_time_note: string | null;
          created_at: string;
          created_by: string;
          do_not_contact_instruction: string | null;
          id: string;
          language_note: string | null;
          organization_id: string;
          preferred_channel: string | null;
          preferred_contact_id: string | null;
          source_note: string | null;
          updated_at: string;
          updated_by: string;
        };
        SetofOptions: {
          from: "*";
          to: "client_communication_settings";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      save_client_payment_terms: {
        Args: {
          p_actor_id: string;
          p_client_id: string;
          p_expected_version: number;
          p_organization_id: string;
          p_terms: Json;
        };
        Returns: Json;
      };
      save_company_document_profile: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_expected_version: number;
          p_organization_id: string;
          p_values: Json;
        };
        Returns: number;
      };
      save_inventory_item: {
        Args: {
          p_actor_id: string;
          p_barcode: string;
          p_initial_location_id: string;
          p_initial_quantity: number;
          p_item: Json;
          p_item_id: string;
          p_organization_id: string;
          p_supplier_name: string;
        };
        Returns: {
          category_id: string | null;
          created_at: string;
          created_by: string | null;
          currency_code: string;
          description: string | null;
          global_minimum_stock: number;
          global_target_stock: number | null;
          id: string;
          internal_sku: string | null;
          is_active: boolean;
          is_billable: boolean;
          item_type: string;
          manufacturer: string | null;
          name: string;
          notes: string | null;
          organization_id: string;
          purchase_price_cents: number | null;
          sale_price_cents: number | null;
          supplier_article_number: string | null;
          supplier_id: string | null;
          tax_rate_basis_points: number;
          track_individual_assets: boolean;
          track_quantity: boolean;
          unit: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "inventory_items";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      save_inventory_item_supplier: {
        Args: {
          p_actor_id: string;
          p_base_quantity: number;
          p_is_preferred: boolean;
          p_item_id: string;
          p_organization_id: string;
          p_pack_quantity: number;
          p_purchase_unit: string;
          p_reference_id: string;
          p_supplier_article_number: string;
          p_supplier_id: string;
          p_supplier_name: string;
          p_unit: string;
        };
        Returns: string;
      };
      save_inventory_stock_count_line: {
        Args: {
          p_actor_id: string;
          p_add?: boolean;
          p_counted_quantity: number;
          p_item_id: string;
          p_organization_id: string;
          p_stock_count_id: string;
          p_unit?: string;
        };
        Returns: number;
      };
      save_inventory_supplier_connection: {
        Args: {
          p_actor_id: string;
          p_client_secret: string;
          p_client_secret_ciphertext: string;
          p_client_secret_key_version: number;
          p_customer_number: string;
          p_expected_connection_id: string;
          p_expected_revision: string;
          p_organization_id: string;
          p_password_ciphertext: string;
          p_password_key_version: number;
          p_supplier_id: string;
          p_supplier_name: string;
          p_user_name: string;
          p_wholesaler_key: string;
        };
        Returns: undefined;
      };
      save_invoice_draft: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_expected_version: number;
          p_invoice_id: string;
          p_lines: Json;
          p_organization_id: string;
          p_terms: Json;
          p_totals: Json;
        };
        Returns: number;
      };
      save_invoice_number_series: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_organization_id: string;
          p_series: Json;
          p_series_id: string;
        };
        Returns: Json;
      };
      save_invoice_settings: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_organization_id: string;
          p_settings: Json;
        };
        Returns: number;
      };
      save_offer_content: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_expected_content_version: number;
          p_offer_id: string;
          p_organization_id: string;
          p_sections: Json;
          p_totals: Json;
        };
        Returns: Json;
      };
      save_offer_package: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_expected_version: number;
          p_lines: Json;
          p_name: string;
          p_organization_id: string;
          p_package_id: string;
        };
        Returns: Json;
      };
      save_offer_text_block: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_body: string;
          p_expected_version: number;
          p_kind: string;
          p_name: string;
          p_organization_id: string;
          p_text_block_id: string;
        };
        Returns: Json;
      };
      save_organization_memory: {
        Args: {
          p_content: string;
          p_document: Database["public"]["Enums"]["ai_memory_document"];
          p_expected_version: number;
          p_organization_id: string;
          p_restore_version: number;
          p_user_id: string;
        };
        Returns: number;
      };
      save_person_memory: {
        Args: {
          p_content: string;
          p_expected_version: number;
          p_organization_id: string;
          p_restore_version: number;
          p_user_id: string;
        };
        Returns: number;
      };
      save_personnel_onboarding_requirement: {
        Args: {
          p_actor_id: string;
          p_blocker_reason: string;
          p_blocks_access: boolean;
          p_description: string;
          p_due_date: string;
          p_expected_version: number;
          p_is_required: boolean;
          p_operation_id: string;
          p_organization_id: string;
          p_owner_employee_record_id: string;
          p_plan_id: string;
          p_request_hash: string;
          p_requirement_id: string;
          p_requirement_type: Database["public"]["Enums"]["personnel_requirement_type"];
          p_state: Database["public"]["Enums"]["personnel_requirement_state"];
          p_title: string;
        };
        Returns: string;
      };
      save_standby_allowance_rule: {
        Args: {
          p_actor_id: string;
          p_amount_cents: number;
          p_effective_from: string;
          p_expected_rule_count: number;
          p_organization_id: string;
          p_unit: string;
        };
        Returns: undefined;
      };
      save_standby_working_time_rule: {
        Args: {
          p_actor_id: string;
          p_counts_as_working_time: boolean;
          p_effective_from: string;
          p_expected_rule_count: number;
          p_organization_id: string;
        };
        Returns: undefined;
      };
      save_wholesaler_connection: {
        Args: {
          p_actor_id: string;
          p_client_secret: string;
          p_client_secret_ciphertext: string;
          p_client_secret_key_version: number;
          p_customer_number: string;
          p_expected_connection_id: string;
          p_expected_revision: string;
          p_organization_id: string;
          p_password_ciphertext: string;
          p_password_key_version: number;
          p_password_required: boolean;
          p_supplier_id: string;
          p_supplier_name: string;
          p_user_name: string;
          p_wholesaler_key: string;
        };
        Returns: undefined;
      };
      save_work_handover_draft: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_items: Json;
          p_organization_id: string;
          p_package_id: string;
          p_request_id: string;
          p_target_id: string;
          p_target_type: string;
        };
        Returns: Json;
      };
      save_work_handover_draft_p1_17_inner: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_items: Json;
          p_organization_id: string;
          p_package_id: string;
          p_request_id: string;
          p_target_id: string;
          p_target_type: string;
        };
        Returns: Json;
      };
      save_work_template_draft: {
        Args: {
          p_actor_id: string;
          p_capabilities?: Json;
          p_dependencies?: Json;
          p_description?: string;
          p_evidence?: Json;
          p_items?: Json;
          p_materials?: Json;
          p_name: string;
          p_organization_id: string;
          p_template_id: string;
        };
        Returns: string;
      };
      schedule_maintenance_visit: {
        Args: {
          p_actor_id: string;
          p_assignments: Json;
          p_capacity_fingerprint: string;
          p_capacity_snapshot: Json;
          p_expected_version: number;
          p_idempotency_key: string;
          p_maintenance_due_work_id: string;
          p_occurrence: Json;
          p_organization_id: string;
          p_qualification_fingerprint: string;
          p_qualification_snapshot: Json;
        };
        Returns: string;
      };
      search_clock_job_options: {
        Args: {
          p_day_end: string;
          p_day_start: string;
          p_is_manager: boolean;
          p_limit?: number;
          p_organization_id: string;
          p_search?: string;
          p_selected_id?: string;
          p_today: string;
          p_user_id: string;
        };
        Returns: Json;
      };
      search_coverage_options: {
        Args: {
          p_client_id?: string;
          p_offset?: number;
          p_organization_id: string;
          p_search?: string;
          p_site_id?: string;
        };
        Returns: Json;
      };
      search_customer_sites_and_contacts: {
        Args: { p_limit: number; p_organization_id: string; p_search: string };
        Returns: Json;
      };
      search_equipment_options: {
        Args: {
          p_client_id?: string;
          p_offset?: number;
          p_organization_id: string;
          p_search?: string;
        };
        Returns: Json;
      };
      search_inventory_item_options: {
        Args: {
          p_offset?: number;
          p_organization_id: string;
          p_search?: string;
        };
        Returns: Json;
      };
      search_leistung_options: {
        Args: {
          p_offset?: number;
          p_organization_id: string;
          p_search?: string;
        };
        Returns: Json;
      };
      search_offer_package_options: {
        Args: {
          p_offset?: number;
          p_organization_id: string;
          p_search?: string;
        };
        Returns: Json;
      };
      search_offer_text_block_options: {
        Args: {
          p_kind: string;
          p_offset?: number;
          p_organization_id: string;
          p_search?: string;
        };
        Returns: Json;
      };
      search_planning_options: {
        Args: {
          p_default_user_ids?: string[];
          p_kind: string;
          p_offset?: number;
          p_organization_id: string;
          p_query?: string;
          p_selected_ids?: string[];
        };
        Returns: Json;
      };
      search_project_options: {
        Args: {
          p_client_id?: string;
          p_offset?: number;
          p_open_only?: boolean;
          p_organization_id: string;
          p_search?: string;
          p_site_id?: string;
        };
        Returns: Json;
      };
      search_service_case_options: {
        Args: {
          p_client_id?: string;
          p_offset?: number;
          p_open_only?: boolean;
          p_organization_id: string;
          p_search?: string;
          p_site_id?: string;
        };
        Returns: Json;
      };
      search_supplier_catalog_articles: {
        Args: { p_limit: number; p_organization_id: string; p_search: string };
        Returns: {
          article_number: string;
          id: string;
          name: string;
          name_addition: string;
          price_cents: number;
          price_kind: string;
          price_quantity: number;
          supplier_name: string;
          unit: string;
        }[];
      };
      search_work_predecessor_options: {
        Args: {
          p_kind: string;
          p_limit?: number;
          p_organization_id: string;
          p_search?: string;
        };
        Returns: Json;
      };
      send_offer: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_channel: string;
          p_content_hash?: string;
          p_document_id?: string;
          p_expected_content_version: number;
          p_expected_version: number;
          p_file_name?: string;
          p_offer_id: string;
          p_organization_id: string;
          p_recipient_address: string;
          p_recipient_name: string;
          p_sent_on: string;
          p_size_bytes?: number;
          p_snapshot: Json;
          p_storage_path?: string;
        };
        Returns: Json;
      };
      set_ai_organization_enabled: {
        Args: {
          p_actor_id: string;
          p_enabled: boolean;
          p_organization_id: string;
        };
        Returns: {
          enabled: boolean;
          id: string;
          monthly_budget_micro_eur: number;
          organization_id: string;
          revision: number;
          updated_at: string;
          updated_by: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "ai_organization_settings";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      set_apprentice_warning_enabled: {
        Args: {
          p_actor_id: string;
          p_enabled: boolean;
          p_organization_id: string;
        };
        Returns: undefined;
      };
      set_client_archived: {
        Args: {
          p_actor_id: string;
          p_archived: boolean;
          p_client_id: string;
          p_organization_id: string;
        };
        Returns: {
          address: string | null;
          archived_at: string | null;
          client_type: Database["public"]["Enums"]["client_type"];
          created_at: string;
          customer_number: string | null;
          email: string | null;
          id: string;
          invoice_delivery: string;
          invoice_email: string | null;
          name: string;
          notes: string | null;
          organization_id: string;
          phone: string | null;
          source_number: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "clients";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      set_client_communication_preference: {
        Args: {
          p_actor_id: string;
          p_channel: string;
          p_client_id: string;
          p_contact_id: string;
          p_organization_id: string;
          p_purpose: string;
          p_source_note: string;
          p_state: string;
        };
        Returns: {
          channel: string;
          client_id: string;
          contact_id: string | null;
          created_at: string;
          created_by: string;
          id: string;
          organization_id: string;
          purpose: string;
          source_note: string | null;
          state: string;
          updated_at: string;
          updated_by: string;
        };
        SetofOptions: {
          from: "*";
          to: "client_communication_preferences";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      set_declared_work_dependency_state: {
        Args: {
          p_actor_id: string;
          p_dependency_id: string;
          p_expected_version: number;
          p_organization_id: string;
          p_reason: string;
          p_state: Database["public"]["Enums"]["work_dependency_manual_state"];
        };
        Returns: {
          artifact_approval_action_id: string | null;
          created_at: string;
          created_by: string | null;
          declared_kind:
            | Database["public"]["Enums"]["work_declared_dependency_kind"]
            | null;
          dependent_job_id: string | null;
          dependent_project_id: string | null;
          description: string | null;
          effect: Database["public"]["Enums"]["work_dependency_effect"];
          id: string;
          manual_state:
            | Database["public"]["Enums"]["work_dependency_manual_state"]
            | null;
          organization_id: string;
          predecessor_instruction_item_id: string | null;
          predecessor_job_id: string | null;
          predecessor_project_id: string | null;
          removed_at: string | null;
          removed_by: string | null;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "work_dependencies";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      set_installed_equipment_archived: {
        Args: {
          p_actor_id: string;
          p_archived: boolean;
          p_equipment_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
          p_organization_id: string;
          p_reason: string;
        };
        Returns: {
          archive_reason: string | null;
          archived_at: string | null;
          archived_by: string | null;
          category: Database["public"]["Enums"]["installed_equipment_category"];
          client_id: string;
          commissioning_date: string | null;
          created_at: string;
          created_by: string;
          equipment_number: string;
          id: string;
          installation_date: string | null;
          location_detail: string | null;
          manufacturer: string | null;
          model: string | null;
          name: string;
          organization_id: string;
          parent_equipment_id: string | null;
          predecessor_equipment_id: string | null;
          site_id: string;
          source_number: string | null;
          state: Database["public"]["Enums"]["installed_equipment_state"];
          subtype:
            | Database["public"]["Enums"]["installed_equipment_subtype"]
            | null;
          technical_notes: string | null;
          updated_at: string;
          updated_by: string;
          version: number;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
          warranty_basis: string | null;
          warranty_end_date: string | null;
          warranty_provider: string | null;
          warranty_start_date: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "installed_equipment";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      set_installed_equipment_work_link: {
        Args: {
          p_actor_id: string;
          p_equipment_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
          p_job_id: string;
          p_linked: boolean;
          p_organization_id: string;
          p_project_id: string;
          p_reason: string;
        };
        Returns: {
          archive_reason: string | null;
          archived_at: string | null;
          archived_by: string | null;
          category: Database["public"]["Enums"]["installed_equipment_category"];
          client_id: string;
          commissioning_date: string | null;
          created_at: string;
          created_by: string;
          equipment_number: string;
          id: string;
          installation_date: string | null;
          location_detail: string | null;
          manufacturer: string | null;
          model: string | null;
          name: string;
          organization_id: string;
          parent_equipment_id: string | null;
          predecessor_equipment_id: string | null;
          site_id: string;
          source_number: string | null;
          state: Database["public"]["Enums"]["installed_equipment_state"];
          subtype:
            | Database["public"]["Enums"]["installed_equipment_subtype"]
            | null;
          technical_notes: string | null;
          updated_at: string;
          updated_by: string;
          version: number;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
          warranty_basis: string | null;
          warranty_end_date: string | null;
          warranty_provider: string | null;
          warranty_start_date: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "installed_equipment";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      set_instruction_item_completion: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_instruction_item_id: string;
          p_is_completed: boolean;
          p_organization_id: string;
        };
        Returns: number;
      };
      set_invoice_kind_series: {
        Args: { p_actor_id: string; p_kinds: Json; p_organization_id: string };
        Returns: undefined;
      };
      set_invoice_prepayment_skonto: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_invoice_id: string;
          p_organization_id: string;
          p_removed: boolean;
        };
        Returns: undefined;
      };
      set_invoice_release_required: {
        Args: {
          p_actor_id: string;
          p_organization_id: string;
          p_release_required: boolean;
        };
        Returns: number;
      };
      set_job_material_reservation: {
        Args: {
          p_actor_id: string;
          p_item_id: string;
          p_line_id: string;
          p_location_id: string;
          p_organization_id: string;
          p_quantity: number;
        };
        Returns: number;
      };
      set_maintenance_due_exception: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
          p_maintenance_due_work_id: string;
          p_organization_id: string;
          p_reason: string;
          p_to_status: Database["public"]["Enums"]["maintenance_due_status"];
        };
        Returns: {
          completed_on: string | null;
          created_at: string;
          created_by: string;
          due_date: string;
          exception_reason: string | null;
          id: string;
          job_id: string | null;
          maintenance_plan_id: string;
          maintenance_plan_revision_id: string;
          next_due_date: string | null;
          organization_id: string;
          original_due_date: string;
          planning_occurrence_id: string | null;
          return_for_due_work_id: string | null;
          scope_outcome:
            | Database["public"]["Enums"]["maintenance_scope_outcome"]
            | null;
          status: Database["public"]["Enums"]["maintenance_due_status"];
          updated_at: string;
          updated_by: string;
          version: number;
          window_end_date: string;
          window_start_date: string;
        };
        SetofOptions: {
          from: "*";
          to: "maintenance_due_work";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      set_maintenance_due_occurrence: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
          p_maintenance_due_work_id: string;
          p_organization_id: string;
          p_planning_occurrence_id: string;
        };
        Returns: {
          completed_on: string | null;
          created_at: string;
          created_by: string;
          due_date: string;
          exception_reason: string | null;
          id: string;
          job_id: string | null;
          maintenance_plan_id: string;
          maintenance_plan_revision_id: string;
          next_due_date: string | null;
          organization_id: string;
          original_due_date: string;
          planning_occurrence_id: string | null;
          return_for_due_work_id: string | null;
          scope_outcome:
            | Database["public"]["Enums"]["maintenance_scope_outcome"]
            | null;
          status: Database["public"]["Enums"]["maintenance_due_status"];
          updated_at: string;
          updated_by: string;
          version: number;
          window_end_date: string;
          window_start_date: string;
        };
        SetofOptions: {
          from: "*";
          to: "maintenance_due_work";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      set_maintenance_plan_archived: {
        Args: {
          p_actor_id: string;
          p_archived: boolean;
          p_expected_version: number;
          p_idempotency_key: string;
          p_maintenance_plan_id: string;
          p_organization_id: string;
          p_reason: string;
        };
        Returns: {
          archived_at: string | null;
          archived_by: string | null;
          client_id: string;
          created_at: string;
          created_by: string;
          current_revision_id: string | null;
          generation_through_date: string | null;
          id: string;
          maintenance_coverage_id: string | null;
          organization_id: string;
          plan_number: string;
          site_id: string;
          status: Database["public"]["Enums"]["maintenance_plan_status"];
          updated_at: string;
          updated_by: string;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "maintenance_plans";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      set_maintenance_plan_coverage: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
          p_maintenance_coverage_id: string;
          p_maintenance_plan_id: string;
          p_organization_id: string;
        };
        Returns: {
          archived_at: string | null;
          archived_by: string | null;
          client_id: string;
          created_at: string;
          created_by: string;
          current_revision_id: string | null;
          generation_through_date: string | null;
          id: string;
          maintenance_coverage_id: string | null;
          organization_id: string;
          plan_number: string;
          site_id: string;
          status: Database["public"]["Enums"]["maintenance_plan_status"];
          updated_at: string;
          updated_by: string;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "maintenance_plans";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      set_organization_user_preference: {
        Args: {
          p_organization_id: string;
          p_path: string[];
          p_user_id: string;
          p_value: Json;
        };
        Returns: undefined;
      };
      set_personnel_access_transition: {
        Args: {
          p_actor_id: string;
          p_effective_at: string;
          p_employee_record_id: string;
          p_expected_version: number;
          p_operation_id: string;
          p_organization_id: string;
          p_reason: string;
          p_request_hash: string;
          p_transition_kind: Database["public"]["Enums"]["personnel_access_transition_kind"];
        };
        Returns: string;
      };
      set_personnel_access_transition_p1_24_base: {
        Args: {
          p_actor_id: string;
          p_effective_at: string;
          p_employee_record_id: string;
          p_expected_version: number;
          p_operation_id: string;
          p_organization_id: string;
          p_reason: string;
          p_request_hash: string;
          p_transition_kind: Database["public"]["Enums"]["personnel_access_transition_kind"];
        };
        Returns: string;
      };
      set_personnel_access_transition_review_base: {
        Args: {
          p_actor_id: string;
          p_effective_at: string;
          p_employee_record_id: string;
          p_expected_version: number;
          p_operation_id: string;
          p_organization_id: string;
          p_reason: string;
          p_request_hash: string;
          p_transition_kind: Database["public"]["Enums"]["personnel_access_transition_kind"];
        };
        Returns: string;
      };
      set_personnel_document_release: {
        Args: {
          p_actor_id: string;
          p_document_version_number: number;
          p_operation_id: string;
          p_organization_id: string;
          p_personnel_document_id: string;
          p_reason: string;
          p_release: boolean;
          p_request_hash: string;
        };
        Returns: string;
      };
      set_personnel_employment_transition: {
        Args: {
          p_actor_id: string;
          p_effective_on: string;
          p_employee_record_id: string;
          p_expected_version: number;
          p_operation_id: string;
          p_organization_id: string;
          p_reason: string;
          p_request_hash: string;
          p_transition_kind: Database["public"]["Enums"]["personnel_employment_transition_kind"];
          p_unresolved_work: Json;
        };
        Returns: string;
      };
      set_planning_occurrence_status: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_occurrence_id: string;
          p_organization_id: string;
          p_reason: string;
          p_status: Database["public"]["Enums"]["planning_occurrence_status"];
        };
        Returns: number;
      };
      set_sickness_evidence: {
        Args: {
          p_actor_id: string;
          p_evidence_required: boolean;
          p_evidence_status: string;
          p_organization_id: string;
          p_report_id: string;
        };
        Returns: {
          absence_type: string;
          cancellation_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          created_at: string;
          day_portion: string;
          employee_record_id: string;
          end_date: string | null;
          evidence_required: boolean;
          evidence_status: string;
          id: string;
          organization_id: string;
          reported_by: string | null;
          start_date: string;
          status: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "sickness_reports";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      set_work_billing_parties: {
        Args: {
          p_actor_id: string;
          p_client_id: string;
          p_expected_version: number;
          p_kind: string;
          p_organization_id: string;
          p_recipient_client_id: string;
          p_work_id: string;
        };
        Returns: {
          client_id: string;
          created_at: string;
          id: string;
          job_id: string | null;
          organization_id: string;
          project_id: string | null;
          recipient_address: string | null;
          recipient_client_id: string;
          recipient_name: string;
          request_id: string | null;
          service_case_id: string | null;
          set_by: string | null;
          source: string;
          version: number;
          work_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "work_billing_parties";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      set_work_blocker_state: {
        Args: {
          p_actor_id: string;
          p_blocker_id: string;
          p_details?: string;
          p_expected_version: number;
          p_next_review_date?: string;
          p_note: string;
          p_organization_id: string;
          p_reason?: Database["public"]["Enums"]["work_blocker_reason"];
          p_responsible_employee_record_id?: string;
          p_state: Database["public"]["Enums"]["work_blocker_state"];
        };
        Returns: number;
      };
      set_work_template_archived: {
        Args: {
          p_actor_id: string;
          p_archived: boolean;
          p_organization_id: string;
          p_template_id: string;
        };
        Returns: undefined;
      };
      settle_ai_run: {
        Args: {
          p_organization_id: string;
          p_run_id: string;
          p_status: Database["public"]["Enums"]["ai_run_status"];
        };
        Returns: number;
      };
      settle_document_delivery: {
        Args: {
          p_attempt: number;
          p_delivery_id: string;
          p_failure_code?: string;
          p_organization_id: string;
          p_outcome: string;
          p_provider_message_id?: string;
        };
        Returns: boolean;
      };
      settle_werkflow_billing_mail: {
        Args: {
          p_failure_code?: string;
          p_mail_id: string;
          p_organization_id: string;
          p_outcome: string;
          p_provider_message_id?: string;
        };
        Returns: boolean;
      };
      settle_werkflow_billing_signal: {
        Args: {
          p_attempt: number;
          p_failure_code?: string;
          p_outcome: string;
          p_stripe_event_id: string;
        };
        Returns: boolean;
      };
      settle_werkflow_duplicate_subscription: {
        Args: { p_organization_id: string; p_stripe_subscription_id: string };
        Returns: undefined;
      };
      stage_supplier_catalog_import_lines: {
        Args: {
          p_actor_id: string;
          p_import_id: string;
          p_lines: Json;
          p_organization_id: string;
        };
        Returns: number;
      };
      start_ai_turn: {
        Args: {
          p_command_id: string;
          p_organization_id: string;
          p_reserve_micro_usd: number;
          p_text: string;
          p_thread_id: string;
          p_title: string;
          p_user_id: string;
        };
        Returns: {
          answer_item_id: string;
          answer_item_sequence: number;
          run_id: string;
          user_item_id: string;
          user_item_sequence: number;
          verdict: string;
        }[];
      };
      start_ai_turn_declining_cards: {
        Args: {
          p_command_id: string;
          p_file_ids: string[];
          p_max_bytes: number;
          p_max_files: number;
          p_organization_id: string;
          p_reserve_micro_usd: number;
          p_text: string;
          p_thread_id: string;
          p_title: string;
          p_user_id: string;
        };
        Returns: {
          answer_item_id: string;
          answer_item_sequence: number;
          declined: string[];
          files: Json;
          run_id: string;
          user_item_id: string;
          user_item_sequence: number;
          verdict: string;
        }[];
      };
      start_ai_turn_with_files: {
        Args: {
          p_command_id: string;
          p_file_ids: string[];
          p_max_bytes: number;
          p_max_files: number;
          p_organization_id: string;
          p_reserve_micro_usd: number;
          p_text: string;
          p_thread_id: string;
          p_title: string;
          p_user_id: string;
        };
        Returns: {
          answer_item_id: string;
          answer_item_sequence: number;
          files: Json;
          run_id: string;
          user_item_id: string;
          user_item_sequence: number;
          verdict: string;
        }[];
      };
      start_inventory_stock_count: {
        Args: {
          p_actor_id: string;
          p_location_id: string;
          p_organization_id: string;
        };
        Returns: string;
      };
      start_offer_revision: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_expected_version: number;
          p_offer_id: string;
          p_organization_id: string;
        };
        Returns: Json;
      };
      start_organization_export: {
        Args: {
          p_actor_id: string;
          p_file_parts: Json;
          p_organization_id: string;
        };
        Returns: string;
      };
      submit_invoice: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_expected_version: number;
          p_invoice_id: string;
          p_organization_id: string;
        };
        Returns: number;
      };
      submit_problem_report: {
        Args: {
          p_actor_id: string;
          p_context: Json;
          p_description: string;
          p_organization_id: string;
          p_report_id: string;
        };
        Returns: number;
      };
      submit_time_account_adjustment: {
        Args: {
          p_account_id: string;
          p_actor_id: string;
          p_adjustment_kind: Database["public"]["Enums"]["time_account_adjustment_kind"];
          p_effective_date: string;
          p_expected_account_version: number;
          p_minutes: number;
          p_operation_id: string;
          p_organization_id: string;
          p_reason: string;
          p_request_hash: string;
        };
        Returns: string;
      };
      take_over_ids_basket: {
        Args: {
          p_actor_id: string;
          p_basket_id: string;
          p_decisions: Json;
          p_net_price: string;
          p_organization_id: string;
          p_unit_codes: Json;
        };
        Returns: string;
      };
      take_unplanned_inventory_material: {
        Args: {
          p_actor_id: string;
          p_item_id: string;
          p_job_id: string;
          p_line_id?: string;
          p_location_id: string;
          p_notes: string;
          p_operation_id?: string;
          p_organization_id: string;
          p_project_id: string;
          p_quantity: number;
          p_reason: string;
        };
        Returns: number;
      };
      transfer_inventory_stock: {
        Args: {
          p_actor_id: string;
          p_from_location_id: string;
          p_item_id: string;
          p_note: string;
          p_operation_id: string;
          p_organization_id: string;
          p_quantity: number;
          p_to_location_id: string;
        };
        Returns: string;
      };
      transition_client_follow_up: {
        Args: {
          p_actor_id: string;
          p_follow_up_id: string;
          p_organization_id: string;
          p_reason?: string;
          p_resolution_note: string;
          p_target_status: string;
        };
        Returns: {
          cancelled_at: string | null;
          cancelled_by: string | null;
          client_id: string;
          completed_at: string | null;
          completed_by: string | null;
          created_at: string;
          created_by: string;
          due_at: string;
          id: string;
          note: string | null;
          organization_id: string;
          owner_user_id: string;
          resolution_note: string | null;
          source_id: string | null;
          source_type: string | null;
          status: string;
          title: string;
          updated_at: string;
          updated_by: string;
        };
        SetofOptions: {
          from: "*";
          to: "client_follow_ups";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      transition_email_change: {
        Args: {
          p_code_hash?: string;
          p_completion_token?: string;
          p_current_email: string;
          p_expected_challenge_id?: string;
          p_new_email?: string;
          p_operation: string;
          p_user_id: string;
        };
        Returns: Json;
      };
      transition_installed_equipment: {
        Args: {
          p_actor_id: string;
          p_effective_at: string;
          p_equipment_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
          p_organization_id: string;
          p_reason: string;
          p_to_state: Database["public"]["Enums"]["installed_equipment_state"];
        };
        Returns: {
          archive_reason: string | null;
          archived_at: string | null;
          archived_by: string | null;
          category: Database["public"]["Enums"]["installed_equipment_category"];
          client_id: string;
          commissioning_date: string | null;
          created_at: string;
          created_by: string;
          equipment_number: string;
          id: string;
          installation_date: string | null;
          location_detail: string | null;
          manufacturer: string | null;
          model: string | null;
          name: string;
          organization_id: string;
          parent_equipment_id: string | null;
          predecessor_equipment_id: string | null;
          site_id: string;
          source_number: string | null;
          state: Database["public"]["Enums"]["installed_equipment_state"];
          subtype:
            | Database["public"]["Enums"]["installed_equipment_subtype"]
            | null;
          technical_notes: string | null;
          updated_at: string;
          updated_by: string;
          version: number;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
          warranty_basis: string | null;
          warranty_end_date: string | null;
          warranty_provider: string | null;
          warranty_start_date: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "installed_equipment";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      transition_maintenance_plan: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
          p_maintenance_plan_id: string;
          p_organization_id: string;
          p_reason: string;
          p_to_status: Database["public"]["Enums"]["maintenance_plan_status"];
        };
        Returns: {
          archived_at: string | null;
          archived_by: string | null;
          client_id: string;
          created_at: string;
          created_by: string;
          current_revision_id: string | null;
          generation_through_date: string | null;
          id: string;
          maintenance_coverage_id: string | null;
          organization_id: string;
          plan_number: string;
          site_id: string;
          status: Database["public"]["Enums"]["maintenance_plan_status"];
          updated_at: string;
          updated_by: string;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "maintenance_plans";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      transition_maintenance_plan_with_due_work: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
          p_maintenance_plan_id: string;
          p_organization_id: string;
          p_reason: string;
          p_through_date: string;
          p_to_status: Database["public"]["Enums"]["maintenance_plan_status"];
        };
        Returns: {
          archived_at: string | null;
          archived_by: string | null;
          client_id: string;
          created_at: string;
          created_by: string;
          current_revision_id: string | null;
          generation_through_date: string | null;
          id: string;
          maintenance_coverage_id: string | null;
          organization_id: string;
          plan_number: string;
          site_id: string;
          status: Database["public"]["Enums"]["maintenance_plan_status"];
          updated_at: string;
          updated_by: string;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "maintenance_plans";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      transition_time_activity: {
        Args: {
          p_acknowledge_long?: boolean;
          p_action: Database["public"]["Enums"]["time_operation_kind"];
          p_actor_id: string;
          p_allocation_kind?: Database["public"]["Enums"]["time_allocation_kind"];
          p_captured_at?: string;
          p_expected_session_id?: string;
          p_expected_version?: number;
          p_internal_type?: Database["public"]["Enums"]["planning_internal_type"];
          p_job_id?: string;
          p_operation_id: string;
          p_organization_id: string;
          p_request_hash: string;
          p_segment_kind?: Database["public"]["Enums"]["time_segment_kind"];
          p_sent_at?: string;
          p_standby_context?: Database["public"]["Enums"]["time_standby_context"];
          p_travel_role?: Database["public"]["Enums"]["time_travel_role"];
          p_travel_route?: Database["public"]["Enums"]["time_travel_route"];
        };
        Returns: Json;
      };
      transition_work_execution: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_organization_id: string;
          p_override_gates?: boolean;
          p_reason?: string;
          p_target_id: string;
          p_target_type: string;
          p_to_state: Database["public"]["Enums"]["work_execution_state"];
        };
        Returns: {
          event_id: string;
          execution_state: Database["public"]["Enums"]["work_execution_state"];
          execution_version: number;
          gate_fingerprint: string;
          gate_snapshot: Json;
        }[];
      };
      transition_work_execution_p1_15: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_organization_id: string;
          p_override_gates?: boolean;
          p_reason?: string;
          p_target_id: string;
          p_target_type: string;
          p_to_state: Database["public"]["Enums"]["work_execution_state"];
        };
        Returns: {
          event_id: string;
          execution_state: Database["public"]["Enums"]["work_execution_state"];
          execution_version: number;
          gate_fingerprint: string;
          gate_snapshot: Json;
        }[];
      };
      trash_document: {
        Args: {
          p_actor_id: string;
          p_document_id: string;
          p_organization_id: string;
        };
        Returns: undefined;
      };
      triage_problem_report: {
        Args: {
          p_actor_id: string;
          p_changes: Json;
          p_expected: Json;
          p_organization_id: string;
          p_report_id: string;
          p_support_ids: string[];
        };
        Returns: undefined;
      };
      unlink_installed_equipment_document: {
        Args: {
          p_actor_id: string;
          p_idempotency_key: string;
          p_link_id: string;
          p_organization_id: string;
        };
        Returns: boolean;
      };
      unlink_maintenance_coverage_document: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
          p_link_id: string;
          p_organization_id: string;
          p_reason: string;
        };
        Returns: boolean;
      };
      unlink_service_case_document: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
          p_link_id: string;
          p_organization_id: string;
          p_reason: string;
        };
        Returns: boolean;
      };
      unpark_job_into_schedule: {
        Args: {
          p_actor_id: string;
          p_assessed_for_date: string;
          p_changes: Json;
          p_coverage_fingerprint: string;
          p_coverage_snapshot: Json;
          p_expected_blocker_version: number;
          p_job_id: string;
          p_organization_id: string;
          p_override_reason: string;
          p_reason: string;
          p_record_assessment: boolean;
          p_replace_assignments: boolean;
          p_requirements_snapshot: Json;
          p_selected_employee_record_ids: string[];
          p_selected_user_ids: string[];
          p_team_source_id: string;
        };
        Returns: {
          actual_completion_date: string | null;
          client_id: string | null;
          contact_id: string | null;
          created_at: string;
          created_by: string;
          description: string | null;
          estimated_duration_minutes: number | null;
          execution_state:
            | Database["public"]["Enums"]["work_execution_state"]
            | null;
          execution_version: number;
          id: string;
          job_number: string | null;
          location: string | null;
          organization_id: string;
          planned_date: string | null;
          planned_time: string | null;
          planned_working_minutes: number | null;
          priority: Database["public"]["Enums"]["job_priority"];
          project_id: string | null;
          site_id: string | null;
          source_number: string | null;
          status: Database["public"]["Enums"]["job_status"];
          title: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "jobs";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      unpark_job_into_schedule_with_visit_assessment: {
        Args: {
          p_actor_id: string;
          p_assessed_for_date: string;
          p_changes: Json;
          p_coverage_fingerprint: string;
          p_coverage_snapshot: Json;
          p_expected_blocker_version: number;
          p_job_id: string;
          p_organization_id: string;
          p_override_reason: string;
          p_reason: string;
          p_record_assessment: boolean;
          p_replace_assignments: boolean;
          p_requirements_snapshot: Json;
          p_selected_employee_record_ids: string[];
          p_selected_user_ids: string[];
          p_team_source_id: string;
          p_visit_assessment: Json;
        };
        Returns: {
          actual_completion_date: string | null;
          client_id: string | null;
          contact_id: string | null;
          created_at: string;
          created_by: string;
          description: string | null;
          estimated_duration_minutes: number | null;
          execution_state:
            | Database["public"]["Enums"]["work_execution_state"]
            | null;
          execution_version: number;
          id: string;
          job_number: string | null;
          location: string | null;
          organization_id: string;
          planned_date: string | null;
          planned_time: string | null;
          planned_working_minutes: number | null;
          priority: Database["public"]["Enums"]["job_priority"];
          project_id: string | null;
          site_id: string | null;
          source_number: string | null;
          status: Database["public"]["Enums"]["job_status"];
          title: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "jobs";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      unpark_work_target: {
        Args: {
          p_actor_id: string;
          p_expected_blocker_version: number;
          p_organization_id: string;
          p_reason: string;
          p_target_id: string;
          p_target_type: string;
        };
        Returns: number;
      };
      update_ai_thread_item: {
        Args: {
          p_body: Json;
          p_item_id: string;
          p_organization_id: string;
          p_status: Database["public"]["Enums"]["ai_thread_item_status"];
          p_user_id: string;
        };
        Returns: undefined;
      };
      update_client_contact: {
        Args: {
          p_actor_id: string;
          p_changes: Json;
          p_contact_id: string;
          p_organization_id: string;
        };
        Returns: {
          client_id: string;
          created_at: string;
          created_by: string | null;
          email: string | null;
          id: string;
          is_active: boolean;
          is_primary: boolean;
          name: string;
          notes: string | null;
          organization_id: string;
          phone: string | null;
          role: string | null;
          site_id: string | null;
          site_role: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "client_contacts";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      update_client_follow_up: {
        Args: {
          p_actor_id: string;
          p_due_at: string;
          p_follow_up_id: string;
          p_note: string;
          p_organization_id: string;
          p_owner_user_id: string;
          p_reason?: string;
          p_source_id: string;
          p_source_type: string;
          p_title: string;
        };
        Returns: {
          cancelled_at: string | null;
          cancelled_by: string | null;
          client_id: string;
          completed_at: string | null;
          completed_by: string | null;
          created_at: string;
          created_by: string;
          due_at: string;
          id: string;
          note: string | null;
          organization_id: string;
          owner_user_id: string;
          resolution_note: string | null;
          source_id: string | null;
          source_type: string | null;
          status: string;
          title: string;
          updated_at: string;
          updated_by: string;
        };
        SetofOptions: {
          from: "*";
          to: "client_follow_ups";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      update_client_master: {
        Args: {
          p_actor_id: string;
          p_changes: Json;
          p_client_id: string;
          p_organization_id: string;
        };
        Returns: {
          address: string | null;
          archived_at: string | null;
          client_type: Database["public"]["Enums"]["client_type"];
          created_at: string;
          customer_number: string | null;
          email: string | null;
          id: string;
          invoice_delivery: string;
          invoice_email: string | null;
          name: string;
          notes: string | null;
          organization_id: string;
          phone: string | null;
          source_number: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "clients";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      update_client_request: {
        Args: {
          p_actor_id: string;
          p_changes: Json;
          p_organization_id: string;
          p_request_id: string;
        };
        Returns: {
          assigned_to: string | null;
          attempt_key: string | null;
          callback_due_at: string | null;
          caller_address: string | null;
          caller_email: string | null;
          caller_name: string | null;
          caller_phone: string | null;
          category: Database["public"]["Enums"]["request_category"];
          client_id: string | null;
          closed_at: string | null;
          closed_by: string | null;
          closed_note: string | null;
          closed_reason:
            | Database["public"]["Enums"]["request_close_reason"]
            | null;
          contact_id: string | null;
          converted_at: string | null;
          converted_by: string | null;
          converted_job_id: string | null;
          converted_offer_id: string | null;
          converted_project_id: string | null;
          created_at: string;
          created_by: string | null;
          details: string | null;
          equipment_id: string | null;
          id: string;
          organization_id: string;
          received_at: string;
          request_number: string | null;
          site_id: string | null;
          source: Database["public"]["Enums"]["request_source"];
          status: Database["public"]["Enums"]["request_status"];
          summary: string;
          updated_at: string;
          urgency: Database["public"]["Enums"]["request_urgency"];
        };
        SetofOptions: {
          from: "*";
          to: "client_requests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      update_client_site: {
        Args: {
          p_actor_id: string;
          p_changes: Json;
          p_organization_id: string;
          p_site_id: string;
        };
        Returns: {
          access_notes: string | null;
          city: string | null;
          client_id: string;
          created_at: string;
          created_by: string | null;
          id: string;
          is_active: boolean;
          is_primary: boolean;
          name: string;
          notes: string | null;
          organization_id: string;
          postal_code: string | null;
          primary_contact_id: string | null;
          source_number: string | null;
          street: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "client_sites";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      update_document_category: {
        Args: {
          p_actor_id: string;
          p_category: string;
          p_document_id: string;
          p_organization_id: string;
        };
        Returns: {
          category: string;
          copied_from_document_id: string | null;
          created_at: string;
          current_version_number: number;
          delete_reason: string | null;
          deleted_at: string | null;
          deleted_by: string | null;
          display_name: string;
          document_date: string;
          filed_at: string | null;
          filed_by: string | null;
          folder_id: string | null;
          id: string;
          metadata: Json;
          mime_type: string | null;
          organization_id: string;
          original_file_name: string;
          retention_class:
            | Database["public"]["Enums"]["document_retention_class"]
            | null;
          retention_ends_on: string | null;
          size_bytes: number;
          source_reference: string | null;
          source_system: string | null;
          storage_bucket: string;
          storage_path: string;
          updated_at: string;
          uploaded_by: string;
        };
        SetofOptions: {
          from: "*";
          to: "documents";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      update_document_links: {
        Args: {
          p_actor_id: string;
          p_add_client_ids: string[];
          p_add_employee_ids: string[];
          p_add_equipment_ids: string[];
          p_add_job_ids: string[];
          p_add_maintenance_coverage_ids: string[];
          p_add_project_ids: string[];
          p_add_service_case_ids: string[];
          p_document_id: string;
          p_organization_id: string;
          p_remove_link_ids: string[];
        };
        Returns: {
          added_count: number;
          removed_count: number;
        }[];
      };
      update_document_origin: {
        Args: {
          p_actor_id: string;
          p_document_id: string;
          p_organization_id: string;
          p_source_reference: string;
          p_source_system: string;
        };
        Returns: {
          category: string;
          copied_from_document_id: string | null;
          created_at: string;
          current_version_number: number;
          delete_reason: string | null;
          deleted_at: string | null;
          deleted_by: string | null;
          display_name: string;
          document_date: string;
          filed_at: string | null;
          filed_by: string | null;
          folder_id: string | null;
          id: string;
          metadata: Json;
          mime_type: string | null;
          organization_id: string;
          original_file_name: string;
          retention_class:
            | Database["public"]["Enums"]["document_retention_class"]
            | null;
          retention_ends_on: string | null;
          size_bytes: number;
          source_reference: string | null;
          source_system: string | null;
          storage_bucket: string;
          storage_path: string;
          updated_at: string;
          uploaded_by: string;
        };
        SetofOptions: {
          from: "*";
          to: "documents";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      update_document_retention: {
        Args: {
          p_actor_id: string;
          p_document_date: string;
          p_document_id: string;
          p_organization_id: string;
          p_retention_class: Database["public"]["Enums"]["document_retention_class"];
        };
        Returns: {
          category: string;
          copied_from_document_id: string | null;
          created_at: string;
          current_version_number: number;
          delete_reason: string | null;
          deleted_at: string | null;
          deleted_by: string | null;
          display_name: string;
          document_date: string;
          filed_at: string | null;
          filed_by: string | null;
          folder_id: string | null;
          id: string;
          metadata: Json;
          mime_type: string | null;
          organization_id: string;
          original_file_name: string;
          retention_class:
            | Database["public"]["Enums"]["document_retention_class"]
            | null;
          retention_ends_on: string | null;
          size_bytes: number;
          source_reference: string | null;
          source_system: string | null;
          storage_bucket: string;
          storage_path: string;
          updated_at: string;
          uploaded_by: string;
        };
        SetofOptions: {
          from: "*";
          to: "documents";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      update_employee_capability: {
        Args: {
          p_actor_id: string;
          p_confirmation_status: string;
          p_evidence_state: string;
          p_issuer: string;
          p_operational_note: string;
          p_organization_id: string;
          p_record_id: string;
          p_renewal_due_date: string;
          p_valid_from: string;
          p_valid_until: string;
        };
        Returns: undefined;
      };
      update_employee_master_data: {
        Args: {
          p_actor_id: string;
          p_organization_id: string;
          p_patch: Json;
          p_record_id: string;
        };
        Returns: undefined;
      };
      update_employment_condition: {
        Args: {
          p_actor_id: string;
          p_condition_id: string;
          p_employment_type: string;
          p_note: string;
          p_organization_id: string;
          p_vacation_days_per_year: number;
          p_valid_from: string;
          p_weekly_hours: number;
        };
        Returns: undefined;
      };
      update_installed_equipment_details: {
        Args: {
          p_actor_id: string;
          p_equipment_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
          p_organization_id: string;
          p_payload: Json;
        };
        Returns: {
          archive_reason: string | null;
          archived_at: string | null;
          archived_by: string | null;
          category: Database["public"]["Enums"]["installed_equipment_category"];
          client_id: string;
          commissioning_date: string | null;
          created_at: string;
          created_by: string;
          equipment_number: string;
          id: string;
          installation_date: string | null;
          location_detail: string | null;
          manufacturer: string | null;
          model: string | null;
          name: string;
          organization_id: string;
          parent_equipment_id: string | null;
          predecessor_equipment_id: string | null;
          site_id: string;
          source_number: string | null;
          state: Database["public"]["Enums"]["installed_equipment_state"];
          subtype:
            | Database["public"]["Enums"]["installed_equipment_subtype"]
            | null;
          technical_notes: string | null;
          updated_at: string;
          updated_by: string;
          version: number;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
          warranty_basis: string | null;
          warranty_end_date: string | null;
          warranty_provider: string | null;
          warranty_start_date: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "installed_equipment";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      update_instruction_item_details: {
        Args: {
          p_actor_id: string;
          p_evidence?: Json;
          p_group_label?: string;
          p_instruction_item_id: string;
          p_item_kind: string;
          p_notes?: string;
          p_organization_id: string;
          p_predecessor_item_ids?: string[];
          p_requirement_state: string;
        };
        Returns: undefined;
      };
      update_job_with_assignments: {
        Args: {
          p_actor_id: string;
          p_assessed_for_date: string;
          p_changes: Json;
          p_coverage_fingerprint: string;
          p_coverage_snapshot: Json;
          p_job_id: string;
          p_organization_id: string;
          p_override_reason: string;
          p_record_assessment: boolean;
          p_replace_assignments: boolean;
          p_requirements_snapshot: Json;
          p_selected_employee_record_ids: string[];
          p_selected_user_ids: string[];
          p_team_source_id: string;
        };
        Returns: {
          actual_completion_date: string | null;
          client_id: string | null;
          contact_id: string | null;
          created_at: string;
          created_by: string;
          description: string | null;
          estimated_duration_minutes: number | null;
          execution_state:
            | Database["public"]["Enums"]["work_execution_state"]
            | null;
          execution_version: number;
          id: string;
          job_number: string | null;
          location: string | null;
          organization_id: string;
          planned_date: string | null;
          planned_time: string | null;
          planned_working_minutes: number | null;
          priority: Database["public"]["Enums"]["job_priority"];
          project_id: string | null;
          site_id: string | null;
          source_number: string | null;
          status: Database["public"]["Enums"]["job_status"];
          title: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "jobs";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      update_job_with_visit_assessment: {
        Args: {
          p_actor_id: string;
          p_assessed_for_date: string;
          p_changes: Json;
          p_coverage_fingerprint: string;
          p_coverage_snapshot: Json;
          p_job_id: string;
          p_organization_id: string;
          p_override_reason: string;
          p_record_assessment: boolean;
          p_replace_assignments: boolean;
          p_requirements_snapshot: Json;
          p_selected_employee_record_ids: string[];
          p_selected_user_ids: string[];
          p_team_source_id: string;
          p_visit_assessment: Json;
        };
        Returns: {
          actual_completion_date: string | null;
          client_id: string | null;
          contact_id: string | null;
          created_at: string;
          created_by: string;
          description: string | null;
          estimated_duration_minutes: number | null;
          execution_state:
            | Database["public"]["Enums"]["work_execution_state"]
            | null;
          execution_version: number;
          id: string;
          job_number: string | null;
          location: string | null;
          organization_id: string;
          planned_date: string | null;
          planned_time: string | null;
          planned_working_minutes: number | null;
          priority: Database["public"]["Enums"]["job_priority"];
          project_id: string | null;
          site_id: string | null;
          source_number: string | null;
          status: Database["public"]["Enums"]["job_status"];
          title: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "jobs";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      update_maintenance_lookahead: {
        Args: {
          p_actor_id: string;
          p_lookahead_days: number;
          p_organization_id: string;
        };
        Returns: undefined;
      };
      update_offer:
        | {
            Args: {
              p_actor_id: string;
              p_attempt_key: string;
              p_closing_text: string;
              p_contact_id: string;
              p_expected_version: number;
              p_offer_id: string;
              p_opening_text: string;
              p_organization_id: string;
              p_owner_user_id: string;
              p_recipient_client_id: string;
              p_site_id: string;
              p_title: string;
              p_valid_until: string;
            };
            Returns: Json;
          }
        | {
            Args: {
              p_actor_id: string;
              p_attempt_key: string;
              p_closing_text: string;
              p_contact_id: string;
              p_expected_version: number;
              p_offer_id: string;
              p_opening_text: string;
              p_organization_id: string;
              p_owner_user_id: string;
              p_recipient_client_id: string;
              p_site_id: string;
              p_skonto_tiers: Json;
              p_title: string;
              p_valid_until: string;
            };
            Returns: Json;
          };
      update_planning_occurrence: {
        Args: {
          p_actor_id: string;
          p_assignments: Json;
          p_capacity_fingerprint: string;
          p_capacity_snapshot: Json;
          p_expected_version: number;
          p_occurrence: Json;
          p_occurrence_id: string;
          p_organization_id: string;
          p_override_reason?: string;
          p_qualification_fingerprint: string;
          p_qualification_snapshot: Json;
        };
        Returns: number;
      };
      update_project_with_jobs: {
        Args: {
          p_changes: Json;
          p_organization_id: string;
          p_project_id: string;
        };
        Returns: {
          client_id: string | null;
          contact_id: string | null;
          created_at: string;
          created_by: string;
          description: string | null;
          execution_override_reason: string | null;
          execution_state_override:
            | Database["public"]["Enums"]["work_execution_state"]
            | null;
          execution_version: number;
          id: string;
          name: string;
          organization_id: string;
          planned_end_date: string | null;
          planned_start_date: string | null;
          project_number: string | null;
          site_id: string | null;
          status_override: Database["public"]["Enums"]["project_status"] | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "projects";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      update_service_case: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_idempotency_key: string;
          p_organization_id: string;
          p_payload: Json;
          p_reason: string;
          p_service_case_id: string;
        };
        Returns: {
          access_instructions: string | null;
          case_number: string;
          charge_context: Database["public"]["Enums"]["service_case_charge_context"];
          client_id: string;
          contact_id: string | null;
          created_at: string;
          created_by: string;
          id: string;
          intake_type: Database["public"]["Enums"]["service_case_intake_type"];
          job_id: string | null;
          organization_id: string;
          original_details: string | null;
          original_statement: string;
          resolution_note: string | null;
          site_id: string;
          source_request_id: string | null;
          status: Database["public"]["Enums"]["service_case_status"];
          summary: string;
          triage_note: string | null;
          updated_at: string;
          updated_by: string;
          urgency: Database["public"]["Enums"]["request_urgency"];
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "service_cases";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      update_team: {
        Args: {
          p_actor_id: string;
          p_description: string;
          p_name: string;
          p_organization_id: string;
          p_team_id: string;
        };
        Returns: undefined;
      };
      update_time_entry: {
        Args: {
          p_actor_id: string;
          p_changes: Json;
          p_entry_id: string;
          p_organization_id: string;
        };
        Returns: {
          capture_source:
            | Database["public"]["Enums"]["time_capture_source"]
            | null;
          created_at: string;
          entry_type: string;
          id: string;
          is_manual: boolean;
          job_id: string | null;
          operation_id: string | null;
          organization_id: string;
          recovery_reason: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: Database["public"]["Enums"]["time_entry_status"];
          timestamp: string;
          updated_at: string;
          user_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "time_entries";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      update_time_tracking_settings:
        | {
            Args: {
              p_actor_id: string;
              p_auto_break_duration_minutes: number;
              p_auto_break_second_duration_minutes: number;
              p_auto_break_second_threshold_minutes: number;
              p_auto_break_threshold_minutes: number;
              p_break_ends: Json;
              p_break_mode: string;
              p_break_policy_history: Json;
              p_expected_settings: Json;
              p_organization_id: string;
            };
            Returns: undefined;
          }
        | {
            Args: {
              p_actor_id: string;
              p_auto_break_duration_minutes: number;
              p_auto_break_threshold_minutes: number;
              p_break_ends: Json;
              p_break_mode: string;
              p_break_policy_history: Json;
              p_expected_settings: Json;
              p_organization_id: string;
            };
            Returns: undefined;
          };
      update_work_schedule: {
        Args: {
          p_actor_id: string;
          p_day_minutes: number[];
          p_note: string;
          p_organization_id: string;
          p_schedule_id: string;
          p_valid_from: string;
        };
        Returns: undefined;
      };
      upsert_work_blocker: {
        Args: {
          p_actor_id: string;
          p_blocker_id: string;
          p_details: string;
          p_expected_version: number;
          p_instruction_item_id: string;
          p_job_id: string;
          p_kind: Database["public"]["Enums"]["work_blocker_kind"];
          p_next_review_date: string;
          p_organization_id: string;
          p_project_id: string;
          p_reason: Database["public"]["Enums"]["work_blocker_reason"];
          p_responsible_employee_record_id: string;
        };
        Returns: {
          blocker_id: string;
          blocker_version: number;
        }[];
      };
      upsert_work_dependency: {
        Args: {
          p_actor_id: string;
          p_declared_kind: Database["public"]["Enums"]["work_declared_dependency_kind"];
          p_dependency_id: string;
          p_dependent_job_id: string;
          p_dependent_project_id: string;
          p_description: string;
          p_effect: Database["public"]["Enums"]["work_dependency_effect"];
          p_expected_version: number;
          p_organization_id: string;
          p_predecessor_instruction_item_id: string;
          p_predecessor_job_id: string;
          p_predecessor_project_id: string;
        };
        Returns: {
          artifact_approval_action_id: string | null;
          created_at: string;
          created_by: string | null;
          declared_kind:
            | Database["public"]["Enums"]["work_declared_dependency_kind"]
            | null;
          dependent_job_id: string | null;
          dependent_project_id: string | null;
          description: string | null;
          effect: Database["public"]["Enums"]["work_dependency_effect"];
          id: string;
          manual_state:
            | Database["public"]["Enums"]["work_dependency_manual_state"]
            | null;
          organization_id: string;
          predecessor_instruction_item_id: string | null;
          predecessor_job_id: string | null;
          predecessor_project_id: string | null;
          removed_at: string | null;
          removed_by: string | null;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        SetofOptions: {
          from: "*";
          to: "work_dependencies";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      void_work_artifact: {
        Args: {
          p_action_id: string;
          p_actor_id: string;
          p_artifact_id: string;
          p_expected_version: number;
          p_organization_id: string;
          p_reason: string;
        };
        Returns: Json;
      };
      werkflow_subscription_holds: {
        Args: { p_cancellation_reason: string; p_status: string };
        Returns: boolean;
      };
      werkflow_subscription_runs: {
        Args: { p_status: string };
        Returns: boolean;
      };
      withdraw_customer_commitment: {
        Args: {
          p_actor_id: string;
          p_commitment_id: string;
          p_organization_id: string;
          p_reason: string;
        };
        Returns: undefined;
      };
      withdraw_offer_acceptance: {
        Args: {
          p_actor_id: string;
          p_attempt_key: string;
          p_expected_version: number;
          p_offer_id: string;
          p_organization_id: string;
          p_reason: string;
        };
        Returns: Json;
      };
      withdraw_pending_time_entries: {
        Args: {
          p_actor_id: string;
          p_entry_ids: string[];
          p_organization_id: string;
        };
        Returns: number;
      };
      withdraw_problem_report_copy: {
        Args: {
          p_organization_id: string;
          p_report_id: string;
          p_scrub_version: number;
        };
        Returns: boolean;
      };
      withdraw_time_account_adjustment: {
        Args: {
          p_actor_id: string;
          p_expected_version: number;
          p_operation_id: string;
          p_organization_id: string;
          p_reason: string;
          p_request_id: string;
        };
        Returns: string;
      };
      withdraw_time_correction: {
        Args: {
          p_actor_id: string;
          p_operation_id: string;
          p_request_id: string;
        };
        Returns: Json;
      };
      withdraw_vacation_request: {
        Args: {
          p_actor_id: string;
          p_organization_id: string;
          p_request_id: string;
        };
        Returns: {
          approved_days_by_year: Json | null;
          cancellation_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          comment: string | null;
          created_at: string;
          day_portion: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_comment: string | null;
          employee_record_id: string;
          end_date: string;
          id: string;
          organization_id: string;
          requested_by: string | null;
          start_date: string;
          status: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "vacation_requests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      withdraw_work_handover: {
        Args: {
          p_actor_id: string;
          p_expected_execution_version: number;
          p_expected_package_version: number;
          p_organization_id: string;
          p_package_id: string;
          p_reason: string;
          p_request_id: string;
        };
        Returns: Json;
      };
      withdraw_work_handover_p1_17_inner: {
        Args: {
          p_actor_id: string;
          p_expected_execution_version: number;
          p_expected_package_version: number;
          p_organization_id: string;
          p_package_id: string;
          p_reason: string;
          p_request_id: string;
        };
        Returns: Json;
      };
    };
    Enums: {
      ai_approval_status:
        | "pending"
        | "executed"
        | "denied"
        | "failed"
        | "expired";
      ai_memory_document: "person" | "betrieb" | "regeln";
      ai_run_status: "reserved" | "succeeded" | "failed" | "cancelled";
      ai_thread_item_kind:
        | "user_message"
        | "assistant_message"
        | "tool_call"
        | "question"
        | "todo_list"
        | "file";
      ai_thread_item_status: "streaming" | "complete" | "failed" | "cancelled";
      change_request_status: "pending" | "approved" | "rejected";
      client_type: "privat" | "gewerblich";
      customer_commitment_source:
        | "telefonisch"
        | "vor_ort"
        | "schriftlich_manuell"
        | "sonstige";
      customer_commitment_status: "active" | "superseded" | "withdrawn";
      dispatch_acknowledgement_state:
        | "acknowledged"
        | "challenged"
        | "carried_forward";
      dispatch_change_kind:
        | "issued"
        | "schedule_changed"
        | "reassigned"
        | "target_scheduled"
        | "instruction_changed"
        | "batch_reschedule";
      dispatch_status: "active" | "cancelled";
      document_retention_class: "ten_years";
      entry_change_type: "edit" | "delete";
      installed_equipment_category:
        | "heat_generation"
        | "storage_and_hot_water"
        | "ventilation"
        | "solar_thermal"
        | "water_and_sanitary_system"
        | "system_component"
        | "other";
      installed_equipment_event_type:
        | "registered"
        | "details_corrected"
        | "installation_recorded"
        | "commissioning_recorded"
        | "warranty_recorded"
        | "activated"
        | "inactivated"
        | "removed"
        | "replaced"
        | "decommissioned"
        | "terminal_action_corrected"
        | "archived"
        | "archive_restored"
        | "work_linked"
        | "work_unlinked"
        | "source_linked"
        | "document_linked"
        | "document_unlinked"
        | "maintenance_plan_carried_over"
        | "maintenance_plan_left"
        | "component_carried_over"
        | "parent_replaced"
        | "maintenance_plan_ended";
      installed_equipment_identifier_type:
        | "serial_number"
        | "manufacturer_product_number"
        | "operator_equipment_number"
        | "other";
      installed_equipment_state:
        | "unknown"
        | "active"
        | "inactive"
        | "removed"
        | "replaced"
        | "decommissioned";
      installed_equipment_subtype:
        | "heat_pump"
        | "gas_boiler"
        | "oil_boiler"
        | "biomass_boiler"
        | "district_heat_interface"
        | "combined_heat_power"
        | "electric_heat_generator"
        | "other_heat_generator"
        | "domestic_hot_water_storage"
        | "buffer_storage"
        | "combined_storage"
        | "fresh_water_station"
        | "instantaneous_water_heater"
        | "domestic_hot_water_heat_pump"
        | "other_storage_or_hot_water"
        | "central_ventilation_with_heat_recovery"
        | "decentral_ventilation_with_heat_recovery"
        | "exhaust_air_ventilation"
        | "other_ventilation"
        | "water_treatment"
        | "pressure_boosting"
        | "wastewater_lifting"
        | "other_water_or_sanitary"
        | "indoor_unit"
        | "outdoor_unit"
        | "burner"
        | "pump"
        | "controller_or_gateway"
        | "collector"
        | "other_component";
      invite_status: "pending" | "accepted" | "expired" | "cancelled";
      job_priority: "niedrig" | "mittel" | "hoch";
      job_status: "nicht_bearbeitet" | "in_bearbeitung" | "fertig" | "geparkt";
      maintenance_coverage_event_type:
        | "created"
        | "updated"
        | "status_changed"
        | "document_linked"
        | "document_unlinked";
      maintenance_coverage_status: "active" | "suspended" | "terminated";
      maintenance_due_event_type:
        | "generated"
        | "visit_linked"
        | "visit_rescheduled"
        | "combined"
        | "completed"
        | "skipped"
        | "cancelled"
        | "superseded"
        | "service_case_linked"
        | "visit_missed"
        | "equipment_replaced";
      maintenance_due_status:
        | "open"
        | "visit_created"
        | "completed"
        | "skipped"
        | "cancelled"
        | "superseded";
      maintenance_missed_visit_reason:
        | "customer_absent"
        | "customer_cancelled"
        | "postponed"
        | "other"
        | "job_cancelled";
      maintenance_next_action:
        | "return_visit"
        | "warranty_check"
        | "offer_replacement"
        | "none";
      maintenance_next_due_basis: "planned_due_date" | "actual_completion_date";
      maintenance_plan_event_type:
        | "created"
        | "revised"
        | "status_changed"
        | "horizon_extended"
        | "archived"
        | "restored"
        | "coverage_changed";
      maintenance_plan_status: "draft" | "active" | "suspended" | "terminated";
      maintenance_scope_outcome: "complete" | "partial" | "unresolved";
      order_extra_decision: "open" | "released" | "declined";
      order_extra_event_type:
        | "reported"
        | "confirmed"
        | "returned"
        | "withdrawn"
        | "priced"
        | "agreed"
        | "released"
        | "disputed"
        | "declined";
      order_extra_lead_state:
        | "reported"
        | "confirmed"
        | "returned"
        | "withdrawn";
      order_extra_price_status: "unpriced" | "priced" | "agreed" | "disputed";
      org_role: "admin" | "buero" | "employee";
      organization_responsibility:
        | "time_approval"
        | "leave_approval"
        | "work_artifact_approval"
        | "work_handover_review";
      payroll_export_scope: "organization_period";
      payroll_export_state:
        | "requested"
        | "generating"
        | "ready"
        | "failed"
        | "superseded";
      payroll_mapping_value_kind:
        | "target"
        | "source_attendance"
        | "effective_attendance"
        | "credited_activity"
        | "vacation"
        | "sickness"
        | "overtime"
        | "night_supplement"
        | "sunday_supplement"
        | "public_holiday_supplement"
        | "manual_adjustment"
        | "expiry"
        | "payout"
        | "opening_balance"
        | "closing_balance"
        | "standby_allowance";
      personnel_access_state:
        | "not_configured"
        | "scheduled"
        | "active"
        | "suspended"
        | "ended";
      personnel_access_transition_kind:
        | "schedule_activation"
        | "activate_now"
        | "suspend_now"
        | "schedule_suspension"
        | "cancel_scheduled"
        | "reactivate"
        | "end_access";
      personnel_acknowledgement_kind:
        | "document_received"
        | "requirement_completed";
      personnel_document_access_class:
        | "personnel_standard"
        | "admin_restricted"
        | "health_evidence";
      personnel_document_evidence_state:
        | "pending"
        | "valid"
        | "expiring"
        | "superseded";
      personnel_employment_state:
        | "planned"
        | "active"
        | "notice"
        | "inactive"
        | "exited";
      personnel_employment_transition_kind:
        | "plan_start"
        | "start"
        | "record_notice"
        | "plan_exit"
        | "mark_inactive"
        | "exit"
        | "cancel_scheduled"
        | "reverse"
        | "reactivate";
      personnel_onboarding_plan_state:
        | "in_progress"
        | "blocked"
        | "ready"
        | "cancelled";
      personnel_requirement_state:
        | "missing"
        | "pending"
        | "fulfilled"
        | "blocked"
        | "waived"
        | "cancelled";
      personnel_requirement_type:
        | "document"
        | "qualification"
        | "employment_condition"
        | "work_schedule"
        | "team"
        | "access"
        | "acknowledgement"
        | "manual";
      personnel_template_state: "draft" | "published" | "archived";
      planning_entry_kind: "job_visit" | "internal";
      planning_internal_type:
        | "internal_work"
        | "meeting"
        | "training"
        | "other";
      planning_occurrence_status: "scheduled" | "skipped" | "cancelled";
      planning_time_kind: "timed" | "all_day";
      project_status:
        | "nicht_begonnen"
        | "in_bearbeitung"
        | "abgeschlossen"
        | "geparkt";
      request_category:
        | "notfall"
        | "stoerung_reparatur"
        | "wartung"
        | "angebotsanfrage"
        | "installation_umbau"
        | "garantie_mangel"
        | "allgemeine_frage"
        | "sonstiges";
      request_close_reason:
        | "kein_bedarf"
        | "abgelehnt"
        | "duplikat"
        | "anderweitig_geloest"
        | "sonstiges";
      request_source: "telefon" | "email" | "vor_ort" | "sonstiges";
      request_status:
        | "offen"
        | "in_klaerung"
        | "umgewandelt"
        | "geschlossen"
        | "hinzugefuegt";
      request_urgency: "niedrig" | "normal" | "hoch" | "notfall";
      responsibility_assignment_source: "role_default" | "direct";
      responsibility_configuration_mode: "role_default" | "selected";
      service_case_charge_context:
        | "unknown"
        | "suspected_warranty"
        | "suspected_contract"
        | "suspected_goodwill"
        | "suspected_rework"
        | "expected_chargeable";
      service_case_event_type:
        | "created"
        | "triage_updated"
        | "status_changed"
        | "job_linked"
        | "job_unlinked"
        | "equipment_links_updated"
        | "relation_linked"
        | "evidence_linked"
        | "document_linked"
        | "document_unlinked";
      service_case_intake_type: "request" | "direct";
      service_case_relation_type:
        | "duplicate_of"
        | "related"
        | "continuation_of";
      service_case_status:
        | "new"
        | "clarification_needed"
        | "visit_required"
        | "follow_up_required"
        | "resolved"
        | "closed_without_visit"
        | "duplicate";
      subscription_status: "active" | "inactive" | "canceled" | "trialing";
      time_absence_treatment: "paid" | "unpaid" | "informational";
      time_account_adjustment_kind: "manual_adjustment" | "expiry" | "payout";
      time_account_event_kind:
        | "opening_balance"
        | "manual_adjustment"
        | "expiry"
        | "payout"
        | "period_close"
        | "period_reopen_reversal";
      time_account_request_status:
        | "submitted"
        | "approved"
        | "rejected"
        | "superseded"
        | "withdrawn";
      time_allocation_kind:
        | "job"
        | "internal_activity"
        | "unallocated"
        | "none";
      time_capture_source:
        | "employee"
        | "manager"
        | "system_recovery"
        | "legacy_compatibility";
      time_correction_event_type:
        | "submitted"
        | "clarification_requested"
        | "resubmitted"
        | "approved"
        | "rejected"
        | "withdrawn"
        | "application_failed";
      time_correction_kind:
        | "add"
        | "edit"
        | "delete"
        | "split"
        | "reclassify"
        | "reallocate"
        | "reassign"
        | "missed_clock";
      time_correction_source_kind:
        | "legacy_entry"
        | "canonical_session"
        | "canonical_segment"
        | "correction_application";
      time_correction_status:
        | "submitted"
        | "clarification_required"
        | "approved"
        | "rejected"
        | "withdrawn"
        | "application_failed";
      time_entry_status: "pending" | "approved" | "rejected" | "pending_delete";
      time_finding_severity:
        | "informational"
        | "approval_required"
        | "close_blocked";
      time_operation_kind:
        | "start"
        | "switch"
        | "end"
        | "continue_legacy"
        | "end_legacy"
        | "recover_continue"
        | "recover_end"
        | "system_repair";
      time_period_finding_decision: "acknowledged" | "approved" | "rejected";
      time_period_finding_kind:
        | "missing_policy"
        | "missing_opening_balance"
        | "missing_schedule"
        | "open_session"
        | "recovery_session"
        | "missing_clock"
        | "overlap"
        | "pending_correction"
        | "absence_conflict"
        | "unallocated_time"
        | "positive_overtime"
        | "stale_calculation"
        | "break_duration"
        | "daily_duration"
        | "rest_duration"
        | "night_work"
        | "sunday_work"
        | "public_holiday_work";
      time_period_state: "prepared" | "closed" | "reopened";
      time_policy_warning_kind:
        | "break_duration"
        | "daily_duration"
        | "rest_duration"
        | "night_work"
        | "sunday_work"
        | "public_holiday_work";
      time_segment_event_type:
        | "session_started"
        | "segment_started"
        | "segment_ended"
        | "session_ended"
        | "recovery_required"
        | "recovery_acknowledged"
        | "legacy_closed"
        | "system_repair";
      time_segment_kind:
        | "work"
        | "travel"
        | "break"
        | "standby"
        | "callout"
        | "internal_activity";
      time_session_status: "open" | "closed" | "recovery_required";
      time_standby_context: "on_site" | "remote" | "unspecified";
      time_supplement_kind: "night" | "sunday" | "public_holiday";
      time_tracking_break_mode: "manual" | "automatic";
      time_travel_role: "driver" | "passenger" | "unspecified";
      time_travel_route:
        | "company_to_site"
        | "home_to_site"
        | "site_to_site"
        | "site_to_company"
        | "other"
        | "unspecified";
      work_artifact_action_type:
        | "review_requested"
        | "review_withdrawn"
        | "internal_approved"
        | "internal_rejected"
        | "correction_requested"
        | "customer_acknowledged"
        | "customer_refused"
        | "customer_reserved"
        | "signature_captured"
        | "exported"
        | "voided";
      work_artifact_change_authorization_channel:
        | "verbal"
        | "written_on_record";
      work_artifact_change_authorization_state:
        | "not_requested"
        | "requested"
        | "authorized"
        | "rejected";
      work_artifact_change_price_basis: "time_and_material" | "agreed_price";
      work_artifact_defect_severity: "low" | "medium" | "high" | "critical";
      work_artifact_defect_state: "open" | "in_progress" | "resolved";
      work_artifact_document_relation:
        | "supporting_evidence"
        | "closure_proof"
        | "signature_mark"
        | "rendered_export";
      work_artifact_kind:
        | "site_diary"
        | "work_report"
        | "measurement"
        | "defect"
        | "change_work";
      work_artifact_measurement_unit:
        | "piece"
        | "meter"
        | "square_meter"
        | "cubic_meter"
        | "liter"
        | "kilogram"
        | "hour"
        | "flat_rate";
      work_artifact_status:
        | "draft"
        | "submitted"
        | "approved"
        | "rejected"
        | "correction_requested"
        | "voided";
      work_artifact_visibility: "internal_only" | "customer_facing";
      work_blocker_kind: "blocker" | "parking";
      work_blocker_reason:
        | "customer"
        | "material"
        | "approval"
        | "capacity"
        | "site_access"
        | "dependency"
        | "external_trade"
        | "safety"
        | "internal_clarification"
        | "other";
      work_blocker_state: "open" | "resolved";
      work_declared_dependency_kind:
        | "approval"
        | "delivery"
        | "site_condition"
        | "external_trade";
      work_dependency_effect: "blocks_start" | "blocks_completion" | "warning";
      work_dependency_manual_state: "open" | "satisfied" | "waived";
      work_execution_state:
        | "not_started"
        | "in_progress"
        | "interrupted"
        | "execution_complete"
        | "handed_over"
        | "cancelled";
      work_handover_commercial_readiness_state:
        | "not_ready"
        | "ready_for_commercial_review"
        | "ready_with_exceptions";
      work_handover_event_type:
        | "draft_saved"
        | "review_returned"
        | "release_reviewed"
        | "released"
        | "override_applied"
        | "handover_withdrawn"
        | "execution_reopened"
        | "successor_created";
      work_handover_package_state: "draft" | "released" | "reopened";
      work_handover_source_kind:
        | "work_artifact_revision"
        | "document_version"
        | "child_handover_release";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<
  keyof Database,
  "public"
>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      ai_approval_status: [
        "pending",
        "executed",
        "denied",
        "failed",
        "expired",
      ],
      ai_memory_document: ["person", "betrieb", "regeln"],
      ai_run_status: ["reserved", "succeeded", "failed", "cancelled"],
      ai_thread_item_kind: [
        "user_message",
        "assistant_message",
        "tool_call",
        "question",
        "todo_list",
        "file",
      ],
      ai_thread_item_status: ["streaming", "complete", "failed", "cancelled"],
      change_request_status: ["pending", "approved", "rejected"],
      client_type: ["privat", "gewerblich"],
      customer_commitment_source: [
        "telefonisch",
        "vor_ort",
        "schriftlich_manuell",
        "sonstige",
      ],
      customer_commitment_status: ["active", "superseded", "withdrawn"],
      dispatch_acknowledgement_state: [
        "acknowledged",
        "challenged",
        "carried_forward",
      ],
      dispatch_change_kind: [
        "issued",
        "schedule_changed",
        "reassigned",
        "target_scheduled",
        "instruction_changed",
        "batch_reschedule",
      ],
      dispatch_status: ["active", "cancelled"],
      document_retention_class: ["ten_years"],
      entry_change_type: ["edit", "delete"],
      installed_equipment_category: [
        "heat_generation",
        "storage_and_hot_water",
        "ventilation",
        "solar_thermal",
        "water_and_sanitary_system",
        "system_component",
        "other",
      ],
      installed_equipment_event_type: [
        "registered",
        "details_corrected",
        "installation_recorded",
        "commissioning_recorded",
        "warranty_recorded",
        "activated",
        "inactivated",
        "removed",
        "replaced",
        "decommissioned",
        "terminal_action_corrected",
        "archived",
        "archive_restored",
        "work_linked",
        "work_unlinked",
        "source_linked",
        "document_linked",
        "document_unlinked",
        "maintenance_plan_carried_over",
        "maintenance_plan_left",
        "component_carried_over",
        "parent_replaced",
        "maintenance_plan_ended",
      ],
      installed_equipment_identifier_type: [
        "serial_number",
        "manufacturer_product_number",
        "operator_equipment_number",
        "other",
      ],
      installed_equipment_state: [
        "unknown",
        "active",
        "inactive",
        "removed",
        "replaced",
        "decommissioned",
      ],
      installed_equipment_subtype: [
        "heat_pump",
        "gas_boiler",
        "oil_boiler",
        "biomass_boiler",
        "district_heat_interface",
        "combined_heat_power",
        "electric_heat_generator",
        "other_heat_generator",
        "domestic_hot_water_storage",
        "buffer_storage",
        "combined_storage",
        "fresh_water_station",
        "instantaneous_water_heater",
        "domestic_hot_water_heat_pump",
        "other_storage_or_hot_water",
        "central_ventilation_with_heat_recovery",
        "decentral_ventilation_with_heat_recovery",
        "exhaust_air_ventilation",
        "other_ventilation",
        "water_treatment",
        "pressure_boosting",
        "wastewater_lifting",
        "other_water_or_sanitary",
        "indoor_unit",
        "outdoor_unit",
        "burner",
        "pump",
        "controller_or_gateway",
        "collector",
        "other_component",
      ],
      invite_status: ["pending", "accepted", "expired", "cancelled"],
      job_priority: ["niedrig", "mittel", "hoch"],
      job_status: ["nicht_bearbeitet", "in_bearbeitung", "fertig", "geparkt"],
      maintenance_coverage_event_type: [
        "created",
        "updated",
        "status_changed",
        "document_linked",
        "document_unlinked",
      ],
      maintenance_coverage_status: ["active", "suspended", "terminated"],
      maintenance_due_event_type: [
        "generated",
        "visit_linked",
        "visit_rescheduled",
        "combined",
        "completed",
        "skipped",
        "cancelled",
        "superseded",
        "service_case_linked",
        "visit_missed",
        "equipment_replaced",
      ],
      maintenance_due_status: [
        "open",
        "visit_created",
        "completed",
        "skipped",
        "cancelled",
        "superseded",
      ],
      maintenance_missed_visit_reason: [
        "customer_absent",
        "customer_cancelled",
        "postponed",
        "other",
        "job_cancelled",
      ],
      maintenance_next_action: [
        "return_visit",
        "warranty_check",
        "offer_replacement",
        "none",
      ],
      maintenance_next_due_basis: [
        "planned_due_date",
        "actual_completion_date",
      ],
      maintenance_plan_event_type: [
        "created",
        "revised",
        "status_changed",
        "horizon_extended",
        "archived",
        "restored",
        "coverage_changed",
      ],
      maintenance_plan_status: ["draft", "active", "suspended", "terminated"],
      maintenance_scope_outcome: ["complete", "partial", "unresolved"],
      order_extra_decision: ["open", "released", "declined"],
      order_extra_event_type: [
        "reported",
        "confirmed",
        "returned",
        "withdrawn",
        "priced",
        "agreed",
        "released",
        "disputed",
        "declined",
      ],
      order_extra_lead_state: [
        "reported",
        "confirmed",
        "returned",
        "withdrawn",
      ],
      order_extra_price_status: ["unpriced", "priced", "agreed", "disputed"],
      org_role: ["admin", "buero", "employee"],
      organization_responsibility: [
        "time_approval",
        "leave_approval",
        "work_artifact_approval",
        "work_handover_review",
      ],
      payroll_export_scope: ["organization_period"],
      payroll_export_state: [
        "requested",
        "generating",
        "ready",
        "failed",
        "superseded",
      ],
      payroll_mapping_value_kind: [
        "target",
        "source_attendance",
        "effective_attendance",
        "credited_activity",
        "vacation",
        "sickness",
        "overtime",
        "night_supplement",
        "sunday_supplement",
        "public_holiday_supplement",
        "manual_adjustment",
        "expiry",
        "payout",
        "opening_balance",
        "closing_balance",
        "standby_allowance",
      ],
      personnel_access_state: [
        "not_configured",
        "scheduled",
        "active",
        "suspended",
        "ended",
      ],
      personnel_access_transition_kind: [
        "schedule_activation",
        "activate_now",
        "suspend_now",
        "schedule_suspension",
        "cancel_scheduled",
        "reactivate",
        "end_access",
      ],
      personnel_acknowledgement_kind: [
        "document_received",
        "requirement_completed",
      ],
      personnel_document_access_class: [
        "personnel_standard",
        "admin_restricted",
        "health_evidence",
      ],
      personnel_document_evidence_state: [
        "pending",
        "valid",
        "expiring",
        "superseded",
      ],
      personnel_employment_state: [
        "planned",
        "active",
        "notice",
        "inactive",
        "exited",
      ],
      personnel_employment_transition_kind: [
        "plan_start",
        "start",
        "record_notice",
        "plan_exit",
        "mark_inactive",
        "exit",
        "cancel_scheduled",
        "reverse",
        "reactivate",
      ],
      personnel_onboarding_plan_state: [
        "in_progress",
        "blocked",
        "ready",
        "cancelled",
      ],
      personnel_requirement_state: [
        "missing",
        "pending",
        "fulfilled",
        "blocked",
        "waived",
        "cancelled",
      ],
      personnel_requirement_type: [
        "document",
        "qualification",
        "employment_condition",
        "work_schedule",
        "team",
        "access",
        "acknowledgement",
        "manual",
      ],
      personnel_template_state: ["draft", "published", "archived"],
      planning_entry_kind: ["job_visit", "internal"],
      planning_internal_type: ["internal_work", "meeting", "training", "other"],
      planning_occurrence_status: ["scheduled", "skipped", "cancelled"],
      planning_time_kind: ["timed", "all_day"],
      project_status: [
        "nicht_begonnen",
        "in_bearbeitung",
        "abgeschlossen",
        "geparkt",
      ],
      request_category: [
        "notfall",
        "stoerung_reparatur",
        "wartung",
        "angebotsanfrage",
        "installation_umbau",
        "garantie_mangel",
        "allgemeine_frage",
        "sonstiges",
      ],
      request_close_reason: [
        "kein_bedarf",
        "abgelehnt",
        "duplikat",
        "anderweitig_geloest",
        "sonstiges",
      ],
      request_source: ["telefon", "email", "vor_ort", "sonstiges"],
      request_status: [
        "offen",
        "in_klaerung",
        "umgewandelt",
        "geschlossen",
        "hinzugefuegt",
      ],
      request_urgency: ["niedrig", "normal", "hoch", "notfall"],
      responsibility_assignment_source: ["role_default", "direct"],
      responsibility_configuration_mode: ["role_default", "selected"],
      service_case_charge_context: [
        "unknown",
        "suspected_warranty",
        "suspected_contract",
        "suspected_goodwill",
        "suspected_rework",
        "expected_chargeable",
      ],
      service_case_event_type: [
        "created",
        "triage_updated",
        "status_changed",
        "job_linked",
        "job_unlinked",
        "equipment_links_updated",
        "relation_linked",
        "evidence_linked",
        "document_linked",
        "document_unlinked",
      ],
      service_case_intake_type: ["request", "direct"],
      service_case_relation_type: [
        "duplicate_of",
        "related",
        "continuation_of",
      ],
      service_case_status: [
        "new",
        "clarification_needed",
        "visit_required",
        "follow_up_required",
        "resolved",
        "closed_without_visit",
        "duplicate",
      ],
      subscription_status: ["active", "inactive", "canceled", "trialing"],
      time_absence_treatment: ["paid", "unpaid", "informational"],
      time_account_adjustment_kind: ["manual_adjustment", "expiry", "payout"],
      time_account_event_kind: [
        "opening_balance",
        "manual_adjustment",
        "expiry",
        "payout",
        "period_close",
        "period_reopen_reversal",
      ],
      time_account_request_status: [
        "submitted",
        "approved",
        "rejected",
        "superseded",
        "withdrawn",
      ],
      time_allocation_kind: ["job", "internal_activity", "unallocated", "none"],
      time_capture_source: [
        "employee",
        "manager",
        "system_recovery",
        "legacy_compatibility",
      ],
      time_correction_event_type: [
        "submitted",
        "clarification_requested",
        "resubmitted",
        "approved",
        "rejected",
        "withdrawn",
        "application_failed",
      ],
      time_correction_kind: [
        "add",
        "edit",
        "delete",
        "split",
        "reclassify",
        "reallocate",
        "reassign",
        "missed_clock",
      ],
      time_correction_source_kind: [
        "legacy_entry",
        "canonical_session",
        "canonical_segment",
        "correction_application",
      ],
      time_correction_status: [
        "submitted",
        "clarification_required",
        "approved",
        "rejected",
        "withdrawn",
        "application_failed",
      ],
      time_entry_status: ["pending", "approved", "rejected", "pending_delete"],
      time_finding_severity: [
        "informational",
        "approval_required",
        "close_blocked",
      ],
      time_operation_kind: [
        "start",
        "switch",
        "end",
        "continue_legacy",
        "end_legacy",
        "recover_continue",
        "recover_end",
        "system_repair",
      ],
      time_period_finding_decision: ["acknowledged", "approved", "rejected"],
      time_period_finding_kind: [
        "missing_policy",
        "missing_opening_balance",
        "missing_schedule",
        "open_session",
        "recovery_session",
        "missing_clock",
        "overlap",
        "pending_correction",
        "absence_conflict",
        "unallocated_time",
        "positive_overtime",
        "stale_calculation",
        "break_duration",
        "daily_duration",
        "rest_duration",
        "night_work",
        "sunday_work",
        "public_holiday_work",
      ],
      time_period_state: ["prepared", "closed", "reopened"],
      time_policy_warning_kind: [
        "break_duration",
        "daily_duration",
        "rest_duration",
        "night_work",
        "sunday_work",
        "public_holiday_work",
      ],
      time_segment_event_type: [
        "session_started",
        "segment_started",
        "segment_ended",
        "session_ended",
        "recovery_required",
        "recovery_acknowledged",
        "legacy_closed",
        "system_repair",
      ],
      time_segment_kind: [
        "work",
        "travel",
        "break",
        "standby",
        "callout",
        "internal_activity",
      ],
      time_session_status: ["open", "closed", "recovery_required"],
      time_standby_context: ["on_site", "remote", "unspecified"],
      time_supplement_kind: ["night", "sunday", "public_holiday"],
      time_tracking_break_mode: ["manual", "automatic"],
      time_travel_role: ["driver", "passenger", "unspecified"],
      time_travel_route: [
        "company_to_site",
        "home_to_site",
        "site_to_site",
        "site_to_company",
        "other",
        "unspecified",
      ],
      work_artifact_action_type: [
        "review_requested",
        "review_withdrawn",
        "internal_approved",
        "internal_rejected",
        "correction_requested",
        "customer_acknowledged",
        "customer_refused",
        "customer_reserved",
        "signature_captured",
        "exported",
        "voided",
      ],
      work_artifact_change_authorization_channel: [
        "verbal",
        "written_on_record",
      ],
      work_artifact_change_authorization_state: [
        "not_requested",
        "requested",
        "authorized",
        "rejected",
      ],
      work_artifact_change_price_basis: ["time_and_material", "agreed_price"],
      work_artifact_defect_severity: ["low", "medium", "high", "critical"],
      work_artifact_defect_state: ["open", "in_progress", "resolved"],
      work_artifact_document_relation: [
        "supporting_evidence",
        "closure_proof",
        "signature_mark",
        "rendered_export",
      ],
      work_artifact_kind: [
        "site_diary",
        "work_report",
        "measurement",
        "defect",
        "change_work",
      ],
      work_artifact_measurement_unit: [
        "piece",
        "meter",
        "square_meter",
        "cubic_meter",
        "liter",
        "kilogram",
        "hour",
        "flat_rate",
      ],
      work_artifact_status: [
        "draft",
        "submitted",
        "approved",
        "rejected",
        "correction_requested",
        "voided",
      ],
      work_artifact_visibility: ["internal_only", "customer_facing"],
      work_blocker_kind: ["blocker", "parking"],
      work_blocker_reason: [
        "customer",
        "material",
        "approval",
        "capacity",
        "site_access",
        "dependency",
        "external_trade",
        "safety",
        "internal_clarification",
        "other",
      ],
      work_blocker_state: ["open", "resolved"],
      work_declared_dependency_kind: [
        "approval",
        "delivery",
        "site_condition",
        "external_trade",
      ],
      work_dependency_effect: ["blocks_start", "blocks_completion", "warning"],
      work_dependency_manual_state: ["open", "satisfied", "waived"],
      work_execution_state: [
        "not_started",
        "in_progress",
        "interrupted",
        "execution_complete",
        "handed_over",
        "cancelled",
      ],
      work_handover_commercial_readiness_state: [
        "not_ready",
        "ready_for_commercial_review",
        "ready_with_exceptions",
      ],
      work_handover_event_type: [
        "draft_saved",
        "review_returned",
        "release_reviewed",
        "released",
        "override_applied",
        "handover_withdrawn",
        "execution_reopened",
        "successor_created",
      ],
      work_handover_package_state: ["draft", "released", "reopened"],
      work_handover_source_kind: [
        "work_artifact_revision",
        "document_version",
        "child_handover_release",
      ],
    },
  },
} as const;
