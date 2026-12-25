
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "assistant_log": {
                  Row: { "id": number,"user_id": string | null,"company_id": string | null,"conversation_id": string | null,"kind": string,"reason": string | null,"created_at": string }
                  Insert: { "id"?: number,"user_id"?: string | null,"company_id"?: string | null,"conversation_id"?: string | null,"kind": string,"reason"?: string | null,"created_at"?: string }
                  Update: { "id"?: number,"user_id"?: string | null,"company_id"?: string | null,"conversation_id"?: string | null,"kind"?: string,"reason"?: string | null,"created_at"?: string }
                  Relationships: []
                },
            "linkedin_steps": {
                  Row: { "id": string,"boost_id": string,"recipient_id": string,"stage": string,"due_at": string,"profile_url": string | null,"invited_at": string | null,"accepted_at": string | null,"messaged_at": string | null,"followed_up_at": string | null,"replied_at": string | null,"updated_by": string | null,"created_at": string,"updated_at": string }
                  Insert: { "id"?: string,"boost_id": string,"recipient_id": string,"stage"?: string,"due_at"?: string,"profile_url"?: string | null,"invited_at"?: string | null,"accepted_at"?: string | null,"messaged_at"?: string | null,"followed_up_at"?: string | null,"replied_at"?: string | null,"updated_by"?: string | null,"created_at"?: string,"updated_at"?: string }
                  Update: { "id"?: string,"boost_id"?: string,"recipient_id"?: string,"stage"?: string,"due_at"?: string,"profile_url"?: string | null,"invited_at"?: string | null,"accepted_at"?: string | null,"messaged_at"?: string | null,"followed_up_at"?: string | null,"replied_at"?: string | null,"updated_by"?: string | null,"created_at"?: string,"updated_at"?: string }
                  Relationships: []
                },
            "guided_progress": {
                  Row: { "id": number,"user_id": string,"company_id": string | null,"opportunity_id": string,"pos": number,"total": number,"label": string,"action": string,"created_at": string }
                  Insert: { "id"?: number,"user_id": string,"company_id"?: string | null,"opportunity_id": string,"pos": number,"total": number,"label": string,"action": string,"created_at"?: string }
                  Update: { "id"?: number,"user_id"?: string,"company_id"?: string | null,"opportunity_id"?: string,"pos"?: number,"total"?: number,"label"?: string,"action"?: string,"created_at"?: string }
                  Relationships: []
                },
            "partner_events": {
                  Row: { "id": string,"partner_company_id": string,"company_id": string | null,"user_id": string | null,"opportunity_id": string | null,"event": string,"service": string | null,"stage": string | null,"created_at": string }
                  Insert: { "id"?: string,"partner_company_id": string,"company_id"?: string | null,"user_id"?: string | null,"opportunity_id"?: string | null,"event": string,"service"?: string | null,"stage"?: string | null,"created_at"?: string }
                  Update: { "id"?: string,"partner_company_id"?: string,"company_id"?: string | null,"user_id"?: string | null,"opportunity_id"?: string | null,"event"?: string,"service"?: string | null,"stage"?: string | null,"created_at"?: string }
                  Relationships: []
                },
            "partner_leads": {
                  Row: { "id": string,"partner_company_id": string,"company_id": string,"user_id": string | null,"opportunity_id": string | null,"service": string | null,"conversation_id": string | null,"status": string,"amount_eur": number | null,"commission_rate": number,"note": string | null,"created_at": string,"updated_at": string }
                  Insert: { "id"?: string,"partner_company_id": string,"company_id": string,"user_id"?: string | null,"opportunity_id"?: string | null,"service"?: string | null,"conversation_id"?: string | null,"status"?: string,"amount_eur"?: number | null,"commission_rate"?: number,"note"?: string | null,"created_at"?: string,"updated_at"?: string }
                  Update: { "id"?: string,"partner_company_id"?: string,"company_id"?: string,"user_id"?: string | null,"opportunity_id"?: string | null,"service"?: string | null,"conversation_id"?: string | null,"status"?: string,"amount_eur"?: number | null,"commission_rate"?: number,"note"?: string | null,"created_at"?: string,"updated_at"?: string }
                  Relationships: []
                },
            "client_meetings": {
                  Row: {
                    "id": string,"user_id": string | null,"email": string,"name": string | null,"starts_at": string,"duration_min": number,"kind": string,"link": string | null,"topic": string,"message": string | null,"status": string,"error": string | null,"created_by": string | null,"created_at": string
                  }
                  Insert: {
                    "id"?: string,"user_id"?: string | null,"email": string,"name"?: string | null,"starts_at": string,"duration_min"?: number,"kind": string,"link"?: string | null,"topic": string,"message"?: string | null,"status"?: string,"error"?: string | null,"created_by"?: string | null,"created_at"?: string
                  }
                  Update: {
                    "id"?: string,"user_id"?: string | null,"email"?: string,"name"?: string | null,"starts_at"?: string,"duration_min"?: number,"kind"?: string,"link"?: string | null,"topic"?: string,"message"?: string | null,"status"?: string,"error"?: string | null,"created_by"?: string | null,"created_at"?: string
                  }
                  Relationships: []
                },
            "company_dc_info": {
                  Row: {
                    "company_id": string,"street": string | null,"postal_code": string | null,"city": string | null,"siret": string | null,"legal_form": string | null,"email": string | null,"phone": string | null,"employees": string | null,"revenue_1": string | null,"revenue_2": string | null,"revenue_3": string | null,"certifications": string | null,"references_text": string | null,"signatory_name": string | null,"signatory_role": string | null,"head_office": string | null,"is_sme": string | null,"registry": string | null,"fiscal_year_end": string | null,"last_fiscal_year": string | null,"insurance": string | null,"decennale": string | null,"proof_url": string | null,"references_list": Json | null,"is_legal_rep": string | null,"legal_rep_name": string | null,"legal_rep_role": string | null,"memoir_defaults": Json | null,"updated_by": string | null,"updated_at": string
                  }
                  Insert: {
                    "company_id": string,"street"?: string | null,"postal_code"?: string | null,"city"?: string | null,"siret"?: string | null,"legal_form"?: string | null,"email"?: string | null,"phone"?: string | null,"employees"?: string | null,"revenue_1"?: string | null,"revenue_2"?: string | null,"revenue_3"?: string | null,"certifications"?: string | null,"references_text"?: string | null,"signatory_name"?: string | null,"signatory_role"?: string | null,"head_office"?: string | null,"is_sme"?: string | null,"registry"?: string | null,"fiscal_year_end"?: string | null,"last_fiscal_year"?: string | null,"insurance"?: string | null,"decennale"?: string | null,"proof_url"?: string | null,"references_list"?: Json | null,"is_legal_rep"?: string | null,"legal_rep_name"?: string | null,"legal_rep_role"?: string | null,"memoir_defaults"?: Json | null,"updated_by"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "company_id"?: string,"street"?: string | null,"postal_code"?: string | null,"city"?: string | null,"siret"?: string | null,"legal_form"?: string | null,"email"?: string | null,"phone"?: string | null,"employees"?: string | null,"revenue_1"?: string | null,"revenue_2"?: string | null,"revenue_3"?: string | null,"certifications"?: string | null,"references_text"?: string | null,"signatory_name"?: string | null,"signatory_role"?: string | null,"head_office"?: string | null,"is_sme"?: string | null,"registry"?: string | null,"fiscal_year_end"?: string | null,"last_fiscal_year"?: string | null,"insurance"?: string | null,"decennale"?: string | null,"proof_url"?: string | null,"references_list"?: Json | null,"is_legal_rep"?: string | null,"legal_rep_name"?: string | null,"legal_rep_role"?: string | null,"memoir_defaults"?: Json | null,"updated_by"?: string | null,"updated_at"?: string
                  }
                  Relationships: []
                },
            "client_contacts": {
                  Row: {
                    "id": string,"company_id": string,"name": string | null,"email": string | null,"phone": string | null,"organization": string | null,"city": string | null,"status": string,"notes": string | null,"source": string,"next_action_on": string | null,"created_by": string | null,"created_at": string,"updated_at": string
                  }
                  Insert: {
                    "id"?: string,"company_id": string,"name"?: string | null,"email"?: string | null,"phone"?: string | null,"organization"?: string | null,"city"?: string | null,"status"?: string,"notes"?: string | null,"source"?: string,"next_action_on"?: string | null,"created_by"?: string | null,"created_at"?: string,"updated_at"?: string
                  }
                  Update: {
                    "id"?: string,"company_id"?: string,"name"?: string | null,"email"?: string | null,"phone"?: string | null,"organization"?: string | null,"city"?: string | null,"status"?: string,"notes"?: string | null,"source"?: string,"next_action_on"?: string | null,"created_by"?: string | null,"created_at"?: string,"updated_at"?: string
                  }
                  Relationships: []
                },
            "alert_leads": {
                  Row: {
                    "buyer_name": string | null,"buyer_slug": string | null,"confirmation_sent_at": string | null,"confirmed_at": string | null,"consent_text": string,"created_at": string,"department_code": string | null,"email": string,"emails_sent": number,"id": string,"last_sent_at": string | null,"last_nudge_at": string | null,"nudges_sent": number,"region": string | null,"sector_slug": string | null,"source_opportunity_id": string | null,"source_path": string | null,"status": string,"token": string,"unsubscribed_at": string | null
                  }
                  Insert: {
                    "buyer_name"?: string | null,"buyer_slug"?: string | null,"confirmation_sent_at"?: string | null,"confirmed_at"?: string | null,"consent_text": string,"created_at"?: string,"department_code"?: string | null,"email": string,"emails_sent"?: number,"id"?: string,"last_sent_at"?: string | null,"last_nudge_at"?: string | null,"nudges_sent"?: number,"region"?: string | null,"sector_slug"?: string | null,"source_opportunity_id"?: string | null,"source_path"?: string | null,"status"?: string,"token"?: string,"unsubscribed_at"?: string | null
                  }
                  Update: {
                    "buyer_name"?: string | null,"buyer_slug"?: string | null,"confirmation_sent_at"?: string | null,"confirmed_at"?: string | null,"consent_text"?: string,"created_at"?: string,"department_code"?: string | null,"email"?: string,"emails_sent"?: number,"id"?: string,"last_sent_at"?: string | null,"last_nudge_at"?: string | null,"nudges_sent"?: number,"region"?: string | null,"sector_slug"?: string | null,"source_opportunity_id"?: string | null,"source_path"?: string | null,"status"?: string,"token"?: string,"unsubscribed_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "alert_leads_source_opportunity_id_fkey"
      columns: ["source_opportunity_id"]
isOneToOne: false
      referencedRelation: "opportunities"
      referencedColumns: ["id"]
    }
                  ]
                },"alerts": {
                  Row: {
                    "buyer_terms": string[],"cpv_prefixes": string[],"exclude_keywords": string | null,"extra_departments": string[],"extra_sectors": string[],"min_budget": number | null,"min_days_left": number | null,"company_size": Database["public"]['Enums']["company_size"] | null,"created_at": string,"department_code": string | null,"frequency": Database["public"]['Enums']["alert_frequency"],"id": string,"include_external": boolean,"is_active": boolean,"keywords": string | null,"last_sent_at": string | null,"match_terms": string[],"name": string,"place_slug": string | null,"radius_km": number | null,"region": string | null,"sector_slug": string | null,"skills": (string)[],"type": Database["public"]['Enums']["opportunity_type"] | null,"unsubscribe_token": string,"user_id": string,"widen_region": string | null
                  }
                  Insert: {
                    "buyer_terms"?: string[],"cpv_prefixes"?: string[],"exclude_keywords"?: string | null,"extra_departments"?: string[],"extra_sectors"?: string[],"min_budget"?: number | null,"min_days_left"?: number | null,"company_size"?: Database["public"]['Enums']["company_size"] | null,"created_at"?: string,"department_code"?: string | null,"frequency"?: Database["public"]['Enums']["alert_frequency"],"id"?: string,"include_external"?: boolean,"is_active"?: boolean,"keywords"?: string | null,"last_sent_at"?: string | null,"match_terms"?: string[],"name": string,"place_slug"?: string | null,"radius_km"?: number | null,"region"?: string | null,"sector_slug"?: string | null,"skills"?: (string)[],"type"?: Database["public"]['Enums']["opportunity_type"] | null,"unsubscribe_token"?: string,"user_id": string,"widen_region"?: string | null
                  }
                  Update: {
                    "buyer_terms"?: string[],"cpv_prefixes"?: string[],"exclude_keywords"?: string | null,"extra_departments"?: string[],"extra_sectors"?: string[],"min_budget"?: number | null,"min_days_left"?: number | null,"company_size"?: Database["public"]['Enums']["company_size"] | null,"created_at"?: string,"department_code"?: string | null,"frequency"?: Database["public"]['Enums']["alert_frequency"],"id"?: string,"include_external"?: boolean,"is_active"?: boolean,"keywords"?: string | null,"last_sent_at"?: string | null,"match_terms"?: string[],"name"?: string,"place_slug"?: string | null,"radius_km"?: number | null,"region"?: string | null,"sector_slug"?: string | null,"skills"?: (string)[],"type"?: Database["public"]['Enums']["opportunity_type"] | null,"unsubscribe_token"?: string,"user_id"?: string,"widen_region"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "alerts_department_code_fkey"
      columns: ["department_code"]
isOneToOne: false
      referencedRelation: "departments"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "alerts_place_slug_fkey"
      columns: ["place_slug"]
isOneToOne: false
      referencedRelation: "places"
      referencedColumns: ["slug"]
    },{
      foreignKeyName: "alerts_sector_slug_fkey"
      columns: ["sector_slug"]
isOneToOne: false
      referencedRelation: "sectors"
      referencedColumns: ["slug"]
    },{
      foreignKeyName: "alerts_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"analytics_events": {
                  Row: {
                    "company_id": string | null,"created_at": string,"event_name": string,"id": number,"properties": NonNullable<Json>,"user_id": string | null
                  }
                  Insert: {
                    "company_id"?: string | null,"created_at"?: string,"event_name": string,"id"?: never,"properties"?: NonNullable<Json>,"user_id"?: string | null
                  }
                  Update: {
                    "company_id"?: string | null,"created_at"?: string,"event_name"?: string,"id"?: never,"properties"?: NonNullable<Json>,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "analytics_events_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "analytics_events_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"articles": {
                  Row: {
                    "body": NonNullable<Json>,"created_at": string,"description": string,"facts": NonNullable<Json>,"id": string,"model": string | null,"published_at": string | null,"slug": string,"status": string,"title": string,"topic_key": string,"updated_at": string,"validation_note": string | null
                  }
                  Insert: {
                    "body": NonNullable<Json>,"created_at"?: string,"description": string,"facts": NonNullable<Json>,"id"?: string,"model"?: string | null,"published_at"?: string | null,"slug": string,"status"?: string,"title": string,"topic_key": string,"updated_at"?: string,"validation_note"?: string | null
                  }
                  Update: {
                    "body"?: NonNullable<Json>,"created_at"?: string,"description"?: string,"facts"?: NonNullable<Json>,"id"?: string,"model"?: string | null,"published_at"?: string | null,"slug"?: string,"status"?: string,"title"?: string,"topic_key"?: string,"updated_at"?: string,"validation_note"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"app_satisfaction":
{ Row: { user_id: string; company_id: string | null; liked: boolean; answered_at: string }; Insert: { user_id: string; company_id?: string | null; liked: boolean; answered_at?: string }; Update: { user_id?: string; company_id?: string | null; liked?: boolean; answered_at?: string }; Relationships: [] },
"audit_logs": {
                  Row: {
                    "action": string,"actor_user_id": string | null,"created_at": string,"entity_id": string | null,"entity_type": string,"id": number,"metadata": NonNullable<Json>
                  }
                  Insert: {
                    "action": string,"actor_user_id"?: string | null,"created_at"?: string,"entity_id"?: string | null,"entity_type": string,"id"?: never,"metadata"?: NonNullable<Json>
                  }
                  Update: {
                    "action"?: string,"actor_user_id"?: string | null,"created_at"?: string,"entity_id"?: string | null,"entity_type"?: string,"id"?: never,"metadata"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_logs_actor_user_id_fkey"
      columns: ["actor_user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"billing_events": {
                  Row: {
                    "company_id": string | null,"processed_at": string,"stripe_event_id": string,"summary": NonNullable<Json>,"type": string
                  }
                  Insert: {
                    "company_id"?: string | null,"processed_at"?: string,"stripe_event_id": string,"summary"?: NonNullable<Json>,"type": string
                  }
                  Update: {
                    "company_id"?: string | null,"processed_at"?: string,"stripe_event_id"?: string,"summary"?: NonNullable<Json>,"type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "billing_events_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"companies": {
                  Row: {
                    "city": string | null,"created_at": string,"created_by": string | null,"department_code": string | null,"id": string,"is_demo": boolean,"is_internal": boolean,"kind": Database["public"]['Enums']["company_kind"],"lat": number | null,"lng": number | null,"logo_auto_checked_at": string | null,"logo_auto_note": string | null,"logo_auto_site": string | null,"logo_auto_version": number,"logo_path": string | null,"logo_source": string | null,"name": string,"plan_code": string,"trial_ends_at": string | null,"trial_started_at": string | null,"postal_code": string | null,"region": string | null,"siren": string | null,"size": Database["public"]['Enums']["company_size"] | null,"slug": string,"status": Database["public"]['Enums']["company_status"],"stripe_customer_id": string | null,"updated_at": string,"verification_note": string | null,"verified_at": string | null,"verified_by": string | null,"website": string | null
                  }
                  Insert: {
                    "city"?: string | null,"created_at"?: string,"created_by"?: string | null,"department_code"?: string | null,"id"?: string,"is_demo"?: boolean,"kind"?: Database["public"]['Enums']["company_kind"],"lat"?: number | null,"lng"?: number | null,"logo_auto_checked_at"?: string | null,"logo_auto_note"?: string | null,"logo_auto_site"?: string | null,"logo_auto_version"?: number,"logo_path"?: string | null,"logo_source"?: string | null,"name": string,"plan_code"?: string,"trial_ends_at"?: string | null,"trial_started_at"?: string | null,"postal_code"?: string | null,"region"?: string | null,"siren"?: string | null,"size"?: Database["public"]['Enums']["company_size"] | null,"slug": string,"status"?: Database["public"]['Enums']["company_status"],"stripe_customer_id"?: string | null,"updated_at"?: string,"verification_note"?: string | null,"verified_at"?: string | null,"verified_by"?: string | null,"website"?: string | null
                  }
                  Update: {
                    "city"?: string | null,"created_at"?: string,"created_by"?: string | null,"department_code"?: string | null,"id"?: string,"is_demo"?: boolean,"kind"?: Database["public"]['Enums']["company_kind"],"lat"?: number | null,"lng"?: number | null,"logo_auto_checked_at"?: string | null,"logo_auto_note"?: string | null,"logo_auto_site"?: string | null,"logo_auto_version"?: number,"logo_path"?: string | null,"logo_source"?: string | null,"name"?: string,"plan_code"?: string,"trial_ends_at"?: string | null,"trial_started_at"?: string | null,"postal_code"?: string | null,"region"?: string | null,"siren"?: string | null,"size"?: Database["public"]['Enums']["company_size"] | null,"slug"?: string,"status"?: Database["public"]['Enums']["company_status"],"stripe_customer_id"?: string | null,"updated_at"?: string,"verification_note"?: string | null,"verified_at"?: string | null,"verified_by"?: string | null,"website"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "companies_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "companies_department_code_fkey"
      columns: ["department_code"]
isOneToOne: false
      referencedRelation: "departments"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "companies_plan_code_fkey"
      columns: ["plan_code"]
isOneToOne: false
      referencedRelation: "plans"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "companies_verified_by_fk"
      columns: ["verified_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"company_invitations": {
                  Row: {
                    "accepted_at": string | null,"company_id": string,"created_at": string,"email": string,"id": string,"invited_by": string | null,"job_title": string | null,"role": Database["public"]['Enums']["company_role"]
                  }
                  Insert: {
                    "accepted_at"?: string | null,"company_id": string,"created_at"?: string,"email": string,"id"?: string,"invited_by"?: string | null,"job_title"?: string | null,"role"?: Database["public"]['Enums']["company_role"]
                  }
                  Update: {
                    "accepted_at"?: string | null,"company_id"?: string,"created_at"?: string,"email"?: string,"id"?: string,"invited_by"?: string | null,"job_title"?: string | null,"role"?: Database["public"]['Enums']["company_role"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_invitations_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "company_invitations_invited_by_fkey"
      columns: ["invited_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"company_photos": {
                  Row: {
                    "caption": string | null,"company_id": string,"created_at": string,"id": string,"position": number,"storage_path": string
                  }
                  Insert: {
                    "caption"?: string | null,"company_id": string,"created_at"?: string,"id"?: string,"position"?: number,"storage_path": string
                  }
                  Update: {
                    "caption"?: string | null,"company_id"?: string,"created_at"?: string,"id"?: string,"position"?: number,"storage_path"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_photos_company_id_fkey"
      columns: ["company_id"]
      isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"company_members": {
                  Row: {
                    "company_id": string,"created_at": string,"id": string,"role": Database["public"]['Enums']["company_role"],"user_id": string
                  }
                  Insert: {
                    "company_id": string,"created_at"?: string,"id"?: string,"role"?: Database["public"]['Enums']["company_role"],"user_id": string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"id"?: string,"role"?: Database["public"]['Enums']["company_role"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_members_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "company_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"company_profiles": {
                  Row: {
                    "certifications": (string)[],"company_id": string,"contact_email": string | null,"contact_phone": string | null,"description": string | null,"employees_range": string | null,"founded_year": number | null,"intervention_radius_km": number | null,"intervention_zone": string | null,"is_public": boolean,"references_text": string | null,"search_vector": unknown,"sectors": (string)[],"skills": (string)[],"tagline": string | null,"updated_at": string
                  }
                  Insert: {
                    "certifications"?: (string)[],"company_id": string,"contact_email"?: string | null,"contact_phone"?: string | null,"description"?: string | null,"employees_range"?: string | null,"founded_year"?: number | null,"intervention_radius_km"?: number | null,"intervention_zone"?: string | null,"is_public"?: boolean,"references_text"?: string | null,"search_vector"?: unknown,"sectors"?: (string)[],"skills"?: (string)[],"tagline"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "certifications"?: (string)[],"company_id"?: string,"contact_email"?: string | null,"contact_phone"?: string | null,"description"?: string | null,"employees_range"?: string | null,"founded_year"?: number | null,"intervention_radius_km"?: number | null,"intervention_zone"?: string | null,"is_public"?: boolean,"references_text"?: string | null,"search_vector"?: unknown,"sectors"?: (string)[],"skills"?: (string)[],"tagline"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_profiles_company_id_fkey"
      columns: ["company_id"]
isOneToOne: true
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"contact_messages": {
                  Row: {
                    "company": string | null,"created_at": string,"email": string,"handled": boolean,"id": string,"message": string,"name": string,"subject": string
                  }
                  Insert: {
                    "company"?: string | null,"created_at"?: string,"email": string,"handled"?: boolean,"id"?: string,"message": string,"name": string,"subject": string
                  }
                  Update: {
                    "company"?: string | null,"created_at"?: string,"email"?: string,"handled"?: boolean,"id"?: string,"message"?: string,"name"?: string,"subject"?: string
                  }
                  Relationships: [
                    
                  ]
                },"conversation_email_mutes": {
                  Row: { "conversation_id": string; "created_at": string; "user_id": string }
                  Insert: { "conversation_id": string; "created_at"?: string; "user_id": string }
                  Update: { "conversation_id"?: string; "created_at"?: string; "user_id"?: string }
                  Relationships: []
                },"brief_generations": {
                  Row: { "opportunity_id": string; "started_at": string }
                  Insert: { "opportunity_id": string; "started_at"?: string }
                  Update: { "opportunity_id"?: string; "started_at"?: string }
                  Relationships: []
                },"pro_grants": {
                  Row: { "created_at": string; "reason": string; "until": string; "user_id": string }
                  Insert: { "created_at"?: string; "reason": string; "until": string; "user_id": string }
                  Update: { "created_at"?: string; "reason"?: string; "until"?: string; "user_id"?: string }
                  Relationships: []
                },"conversations": {
                  Row: {
                    "buyer_company_id": string,"created_at": string,"created_by": string | null,"direct": boolean,"id": string,"last_message_at": string,"opportunity_id": string | null,"service_offer_id": string | null,"subject": string | null,"supplier_company_id": string
                  }
                  Insert: {
                    "buyer_company_id": string,"created_at"?: string,"created_by"?: string | null,"direct"?: boolean,"id"?: string,"last_message_at"?: string,"opportunity_id"?: string | null,"service_offer_id"?: string | null,"subject"?: string | null,"supplier_company_id": string
                  }
                  Update: {
                    "buyer_company_id"?: string,"created_at"?: string,"created_by"?: string | null,"direct"?: boolean,"id"?: string,"last_message_at"?: string,"opportunity_id"?: string | null,"service_offer_id"?: string | null,"subject"?: string | null,"supplier_company_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversations_buyer_company_id_fkey"
      columns: ["buyer_company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "conversations_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "conversations_opportunity_id_fkey"
      columns: ["opportunity_id"]
isOneToOne: false
      referencedRelation: "opportunities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "conversations_service_offer_id_fkey"
      columns: ["service_offer_id"]
isOneToOne: false
      referencedRelation: "service_offers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "conversations_supplier_company_id_fkey"
      columns: ["supplier_company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"cron_cpu_runs": {
                  Row: {
                    "cpu_ms": number,"id": number,"started_at": string,"task": string,"wall_ms": number
                  }
                  Insert: {
                    "cpu_ms": number,"id"?: never,"started_at"?: string,"task": string,"wall_ms": number
                  }
                  Update: {
                    "cpu_ms"?: number,"id"?: never,"started_at"?: string,"task"?: string,"wall_ms"?: number
                  }
                  Relationships: [
                    
                  ]
                },"board_sessions": {
                  Row: {
                    "alert_key": string | null,"ceo_message": string | null,"day": string,"emailed_at": string | null,"error": string | null,"finished_at": string | null,"id": string,"kind": string,"started_at": string,"status": string,"title": string | null
                  }
                  Insert: {
                    "alert_key"?: string | null,"ceo_message"?: string | null,"day": string,"emailed_at"?: string | null,"error"?: string | null,"finished_at"?: string | null,"id"?: string,"kind": string,"started_at"?: string,"status"?: string,"title"?: string | null
                  }
                  Update: {
                    "alert_key"?: string | null,"ceo_message"?: string | null,"day"?: string,"emailed_at"?: string | null,"error"?: string | null,"finished_at"?: string | null,"id"?: string,"kind"?: string,"started_at"?: string,"status"?: string,"title"?: string | null
                  }
                  Relationships: []
                },"board_decisions": {
                  Row: {
                    "budget_eur": number | null,"ceo_reason": string | null,"ceo_verdict": string | null,"check_after_days": number | null,"created_at": string,"critic": string | null,"critic_opinion": string | null,"critique": string | null,"data_used": string | null,"decision": string,"expected": string | null,"founder_comment": string | null,"founder_decided_at": string | null,"founder_id": string | null,"id": string,"justification": string,"metric": string | null,"problem": string,"proposer": string,"risks": string | null,"session_id": string,"status": string,"target": string | null,"updated_at": string,"urgency": string
                  }
                  Insert: {
                    "budget_eur"?: number | null,"ceo_reason"?: string | null,"ceo_verdict"?: string | null,"check_after_days"?: number | null,"created_at"?: string,"critic"?: string | null,"critic_opinion"?: string | null,"critique"?: string | null,"data_used"?: string | null,"decision": string,"expected"?: string | null,"founder_comment"?: string | null,"founder_decided_at"?: string | null,"founder_id"?: string | null,"id"?: string,"justification": string,"metric"?: string | null,"problem": string,"proposer": string,"risks"?: string | null,"session_id": string,"status"?: string,"target"?: string | null,"updated_at"?: string,"urgency"?: string
                  }
                  Update: {
                    "budget_eur"?: number | null,"ceo_reason"?: string | null,"ceo_verdict"?: string | null,"check_after_days"?: number | null,"created_at"?: string,"critic"?: string | null,"critic_opinion"?: string | null,"critique"?: string | null,"data_used"?: string | null,"decision"?: string,"expected"?: string | null,"founder_comment"?: string | null,"founder_decided_at"?: string | null,"founder_id"?: string | null,"id"?: string,"justification"?: string,"metric"?: string | null,"problem"?: string,"proposer"?: string,"risks"?: string | null,"session_id"?: string,"status"?: string,"target"?: string | null,"updated_at"?: string,"urgency"?: string
                  }
                  Relationships: []
                },"board_messages": {
                  Row: {
                    "author": string,"content": NonNullable<Json>,"created_at": string,"decision_id": string | null,"id": number,"kind": string,"session_id": string | null
                  }
                  Insert: {
                    "author": string,"content": NonNullable<Json>,"created_at"?: string,"decision_id"?: string | null,"id"?: number,"kind": string,"session_id"?: string | null
                  }
                  Update: {
                    "author"?: string,"content"?: NonNullable<Json>,"created_at"?: string,"decision_id"?: string | null,"id"?: number,"kind"?: string,"session_id"?: string | null
                  }
                  Relationships: []
                },"weekly_reviews": {
                  Row: {
                    "emailed_at": string | null,"error": string | null,"facts": NonNullable<Json>,"generated_at": string,"model": string | null,"summary": Json | null,"week_start": string
                  }
                  Insert: {
                    "emailed_at"?: string | null,"error"?: string | null,"facts": NonNullable<Json>,"generated_at"?: string,"model"?: string | null,"summary"?: Json | null,"week_start": string
                  }
                  Update: {
                    "emailed_at"?: string | null,"error"?: string | null,"facts"?: NonNullable<Json>,"generated_at"?: string,"model"?: string | null,"summary"?: Json | null,"week_start"?: string
                  }
                  Relationships: []
                },"daily_reports": {
                  Row: {
                    "day": string,"emailed_at": string | null,"error": string | null,"facts": NonNullable<Json>,"generated_at": string,"model": string | null,"note": string | null,"summary": Json | null
                  }
                  Insert: {
                    "day": string,"emailed_at"?: string | null,"error"?: string | null,"facts": NonNullable<Json>,"generated_at"?: string,"model"?: string | null,"note"?: string | null,"summary"?: Json | null
                  }
                  Update: {
                    "day"?: string,"emailed_at"?: string | null,"error"?: string | null,"facts"?: NonNullable<Json>,"generated_at"?: string,"model"?: string | null,"note"?: string | null,"summary"?: Json | null
                  }
                  Relationships: [
                    
                  ]
                },"departments": {
                  Row: {
                    "code": string,"name": string,"nuts3": string | null,"region": string,"slug": string
                  }
                  Insert: {
                    "code": string,"name": string,"nuts3"?: string | null,"region": string,"slug": string
                  }
                  Update: {
                    "code"?: string,"name"?: string,"nuts3"?: string | null,"region"?: string,"slug"?: string
                  }
                  Relationships: [
                    
                  ]
                },"email_outbox": {
                  Row: {
                    "attempts": number,"created_at": string,"id": string,"last_error": string | null,"payload": NonNullable<Json>,"sent_at": string | null,"status": Database["public"]['Enums']["email_status"],"subject": string,"template": string,"to_email": string,"user_id": string | null
                  }
                  Insert: {
                    "attempts"?: number,"created_at"?: string,"id"?: string,"last_error"?: string | null,"payload"?: NonNullable<Json>,"sent_at"?: string | null,"status"?: Database["public"]['Enums']["email_status"],"subject": string,"template": string,"to_email": string,"user_id"?: string | null
                  }
                  Update: {
                    "attempts"?: number,"created_at"?: string,"id"?: string,"last_error"?: string | null,"payload"?: NonNullable<Json>,"sent_at"?: string | null,"status"?: Database["public"]['Enums']["email_status"],"subject"?: string,"template"?: string,"to_email"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "email_outbox_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"external_sources": {
                  Row: {
                    "attribution": string | null,"base_url": string | null,"code": string | null,"config": NonNullable<Json>,"connector": string,"created_at": string,"description": string | null,"id": string,"import_method": string,"is_active": boolean,"is_demo": boolean,"last_error": string | null,"last_success_at": string | null,"last_sync_at": string | null,"legal_validated_at": string | null,"legal_validated_by": string | null,"license": string | null,"name": string,"next_sync_at": string | null,"notes": string | null,"status": Database["public"]['Enums']["source_status"],"sync_frequency": string,"terms_url": string | null,"updated_at": string
                  }
                  Insert: {
                    "attribution"?: string | null,"base_url"?: string | null,"code"?: string | null,"config"?: NonNullable<Json>,"connector"?: string,"created_at"?: string,"description"?: string | null,"id"?: string,"import_method"?: string,"is_active"?: boolean,"is_demo"?: boolean,"last_error"?: string | null,"last_success_at"?: string | null,"last_sync_at"?: string | null,"legal_validated_at"?: string | null,"legal_validated_by"?: string | null,"license"?: string | null,"name": string,"next_sync_at"?: string | null,"notes"?: string | null,"status"?: Database["public"]['Enums']["source_status"],"sync_frequency"?: string,"terms_url"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "attribution"?: string | null,"base_url"?: string | null,"code"?: string | null,"config"?: NonNullable<Json>,"connector"?: string,"created_at"?: string,"description"?: string | null,"id"?: string,"import_method"?: string,"is_active"?: boolean,"is_demo"?: boolean,"last_error"?: string | null,"last_success_at"?: string | null,"last_sync_at"?: string | null,"legal_validated_at"?: string | null,"legal_validated_by"?: string | null,"license"?: string | null,"name"?: string,"next_sync_at"?: string | null,"notes"?: string | null,"status"?: Database["public"]['Enums']["source_status"],"sync_frequency"?: string,"terms_url"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "external_sources_legal_validated_by_fkey"
      columns: ["legal_validated_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"company_follows": {
                  Row: {
                    "created_at": string,"created_by": string | null,"followed_company_id": string,"follower_company_id": string
                  }
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"followed_company_id": string,"follower_company_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"followed_company_id"?: string,"follower_company_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_follows_followed_company_id_fkey"
      columns: ["followed_company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "company_follows_follower_company_id_fkey"
      columns: ["follower_company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"favorites": {
                  Row: {
                    "company_id": string | null,"created_at": string,"id": string,"opportunity_id": string | null,"user_id": string
                  }
                  Insert: {
                    "company_id"?: string | null,"created_at"?: string,"id"?: string,"opportunity_id"?: string | null,"user_id": string
                  }
                  Update: {
                    "company_id"?: string | null,"created_at"?: string,"id"?: string,"opportunity_id"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "favorites_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "favorites_opportunity_id_fkey"
      columns: ["opportunity_id"]
isOneToOne: false
      referencedRelation: "opportunities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "favorites_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"growth_snapshots": {
                  Row: {
                    "changes": NonNullable<Json>,"computed_at": string,"day": string,"metrics": NonNullable<Json>,"strategy": NonNullable<Json>
                  }
                  Insert: {
                    "changes"?: NonNullable<Json>,"computed_at"?: string,"day": string,"metrics": NonNullable<Json>,"strategy": NonNullable<Json>
                  }
                  Update: {
                    "changes"?: NonNullable<Json>,"computed_at"?: string,"day"?: string,"metrics"?: NonNullable<Json>,"strategy"?: NonNullable<Json>
                  }
                  Relationships: [
                    
                  ]
                },"interests": {
                  Row: {
                    "buyer_note": string | null,"company_id": string,"created_at": string,"id": string,"message": string | null,"opportunity_id": string,"status": Database["public"]['Enums']["interest_status"],"updated_at": string,"user_id": string | null
                  }
                  Insert: {
                    "buyer_note"?: string | null,"company_id": string,"created_at"?: string,"id"?: string,"message"?: string | null,"opportunity_id": string,"status"?: Database["public"]['Enums']["interest_status"],"updated_at"?: string,"user_id"?: string | null
                  }
                  Update: {
                    "buyer_note"?: string | null,"company_id"?: string,"created_at"?: string,"id"?: string,"message"?: string | null,"opportunity_id"?: string,"status"?: Database["public"]['Enums']["interest_status"],"updated_at"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "interests_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "interests_opportunity_id_fkey"
      columns: ["opportunity_id"]
isOneToOne: false
      referencedRelation: "opportunities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "interests_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"invoices": {
                  Row: {
                    "amount_due_cents": number,"amount_paid_cents": number,"company_id": string,"created_at": string,"currency": string,"hosted_invoice_url": string | null,"id": string,"invoice_pdf": string | null,"number": string | null,"period_end": string | null,"period_start": string | null,"status": string,"stripe_invoice_id": string,"stripe_subscription_id": string | null,"updated_at": string
                  }
                  Insert: {
                    "amount_due_cents"?: number,"amount_paid_cents"?: number,"company_id": string,"created_at"?: string,"currency"?: string,"hosted_invoice_url"?: string | null,"id"?: string,"invoice_pdf"?: string | null,"number"?: string | null,"period_end"?: string | null,"period_start"?: string | null,"status": string,"stripe_invoice_id": string,"stripe_subscription_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "amount_due_cents"?: number,"amount_paid_cents"?: number,"company_id"?: string,"created_at"?: string,"currency"?: string,"hosted_invoice_url"?: string | null,"id"?: string,"invoice_pdf"?: string | null,"number"?: string | null,"period_end"?: string | null,"period_start"?: string | null,"status"?: string,"stripe_invoice_id"?: string,"stripe_subscription_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoices_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"messages": {
                  Row: {
                    "attachment_name": string | null,"attachment_path": string | null,"body": string,"conversation_id": string,"created_at": string,"id": string,"read_at": string | null,"sender_company_id": string,"sender_user_id": string | null
                  }
                  Insert: {
                    "attachment_name"?: string | null,"attachment_path"?: string | null,"body": string,"conversation_id": string,"created_at"?: string,"id"?: string,"read_at"?: string | null,"sender_company_id": string,"sender_user_id"?: string | null
                  }
                  Update: {
                    "attachment_name"?: string | null,"attachment_path"?: string | null,"body"?: string,"conversation_id"?: string,"created_at"?: string,"id"?: string,"read_at"?: string | null,"sender_company_id"?: string,"sender_user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "messages_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "messages_sender_company_id_fkey"
      columns: ["sender_company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "messages_sender_user_id_fkey"
      columns: ["sender_user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"moderation_actions": {
                  Row: {
                    "action": Database["public"]['Enums']["moderation_action_type"],"created_at": string,"id": string,"moderator_id": string | null,"reason": string | null,"target_id": string,"target_type": Database["public"]['Enums']["report_target"]
                  }
                  Insert: {
                    "action": Database["public"]['Enums']["moderation_action_type"],"created_at"?: string,"id"?: string,"moderator_id"?: string | null,"reason"?: string | null,"target_id": string,"target_type": Database["public"]['Enums']["report_target"]
                  }
                  Update: {
                    "action"?: Database["public"]['Enums']["moderation_action_type"],"created_at"?: string,"id"?: string,"moderator_id"?: string | null,"reason"?: string | null,"target_id"?: string,"target_type"?: Database["public"]['Enums']["report_target"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "moderation_actions_moderator_id_fkey"
      columns: ["moderator_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"need_campaigns": {
                  Row: {
                    "analysis": NonNullable<Json>,"created_at": string,"error": string | null,"id": string,"last_run_at": string | null,"members_identified": number,"members_notified": number,"members_relevant": number,"note": string | null,"opportunity_id": string,"outreach_campaign_id": string | null,"prospects_added_on": string | null,"prospects_identified": number,"prospects_relevant": number,"runs": number,"status": string,"updated_at": string
                  }
                  Insert: {
                    "analysis"?: NonNullable<Json>,"created_at"?: string,"error"?: string | null,"id"?: string,"last_run_at"?: string | null,"members_identified"?: number,"members_notified"?: number,"members_relevant"?: number,"note"?: string | null,"opportunity_id": string,"outreach_campaign_id"?: string | null,"prospects_added_on"?: string | null,"prospects_identified"?: number,"prospects_relevant"?: number,"runs"?: number,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "analysis"?: NonNullable<Json>,"created_at"?: string,"error"?: string | null,"id"?: string,"last_run_at"?: string | null,"members_identified"?: number,"members_notified"?: number,"members_relevant"?: number,"note"?: string | null,"opportunity_id"?: string,"outreach_campaign_id"?: string | null,"prospects_added_on"?: string | null,"prospects_identified"?: number,"prospects_relevant"?: number,"runs"?: number,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "need_campaigns_opportunity_id_fkey"
      columns: ["opportunity_id"]
isOneToOne: true
      referencedRelation: "opportunities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "need_campaigns_outreach_campaign_id_fkey"
      columns: ["outreach_campaign_id"]
isOneToOne: false
      referencedRelation: "outreach_campaigns"
      referencedColumns: ["id"]
    }
                  ]
                },"founder_offer_sends": {
                  Row: {
                    "created_at": string,"step": string,"user_id": string
                  }
                  Insert: {
                    "created_at"?: string,"step": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"step"?: string,"user_id"?: string
                  }
                  Relationships: []
                },"search_usage": {
                  Row: {
                    "day": string,"searches": number,"user_id": string
                  }
                  Insert: {
                    "day"?: string,"searches"?: number,"user_id": string
                  }
                  Update: {
                    "day"?: string,"searches"?: number,"user_id"?: string
                  }
                  Relationships: []
                },"service_offers": {
                  Row: {
                    "available_from": string | null,"available_until": string | null,"capacity": string | null,"city": string | null,"company_id": string,"created_at": string,"created_by": string | null,"department_code": string | null,"description": string,"expires_at": string,"from_opportunity_id": string | null,"id": string,"is_demo": boolean,"nationwide": boolean,"published_at": string,"removed_reason": string | null,"sector_slug": string | null,"status": string,"title": string,"updated_at": string
                  }
                  Insert: {
                    "available_from"?: string | null,"available_until"?: string | null,"capacity"?: string | null,"city"?: string | null,"company_id": string,"created_at"?: string,"created_by"?: string | null,"department_code"?: string | null,"description": string,"expires_at"?: string,"from_opportunity_id"?: string | null,"id"?: string,"is_demo"?: boolean,"nationwide"?: boolean,"published_at"?: string,"removed_reason"?: string | null,"sector_slug"?: string | null,"status"?: string,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "available_from"?: string | null,"available_until"?: string | null,"capacity"?: string | null,"city"?: string | null,"company_id"?: string,"created_at"?: string,"created_by"?: string | null,"department_code"?: string | null,"description"?: string,"expires_at"?: string,"from_opportunity_id"?: string | null,"id"?: string,"is_demo"?: boolean,"nationwide"?: boolean,"published_at"?: string,"removed_reason"?: string | null,"sector_slug"?: string | null,"status"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "service_offers_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "service_offers_sector_slug_fkey"
      columns: ["sector_slug"]
isOneToOne: false
      referencedRelation: "sectors"
      referencedColumns: ["slug"]
    },{
      foreignKeyName: "service_offers_department_code_fkey"
      columns: ["department_code"]
isOneToOne: false
      referencedRelation: "departments"
      referencedColumns: ["code"]
    }
                  ]
                },"tender_briefs": {
                  Row: {
                    "content": Json,"created_at": string,"opportunity_id": string,"source_ref": string | null,"input_tokens": number | null,"output_tokens": number | null,"generated_at": string | null
                  }
                  Insert: {
                    "content": Json,"created_at"?: string,"opportunity_id": string,"source_ref"?: string | null,"input_tokens"?: number | null,"output_tokens"?: number | null,"generated_at"?: string | null
                  }
                  Update: {
                    "content"?: Json,"created_at"?: string,"opportunity_id"?: string,"source_ref"?: string | null,"input_tokens"?: number | null,"output_tokens"?: number | null,"generated_at"?: string | null
                  }
                  Relationships: []
                },"company_contacts": {
                  Row: {
                    "company": string,"created_at": string,"email": string,"id": string,"message": string,"name": string,"company_id": string,"outreach_recipient_id": string | null,"phone": string | null,"activity": string | null,"city": string | null,"handled_at": string | null,"kind": string,"outcome": string | null,"remind_at": string | null,"reminders": number,"seen_at": string | null,"snoozed_until": string | null
                  }
                  Insert: {
                    "company": string,"created_at"?: string,"email": string,"id"?: string,"message": string,"name": string,"company_id": string,"outreach_recipient_id"?: string | null,"phone"?: string | null,"activity"?: string | null,"city"?: string | null,"handled_at"?: string | null,"kind"?: string,"outcome"?: string | null,"remind_at"?: string | null,"reminders"?: number,"seen_at"?: string | null,"snoozed_until"?: string | null
                  }
                  Update: {
                    "company"?: string,"created_at"?: string,"email"?: string,"id"?: string,"message"?: string,"name"?: string,"company_id"?: string,"outreach_recipient_id"?: string | null,"phone"?: string | null,"activity"?: string | null,"city"?: string | null,"handled_at"?: string | null,"kind"?: string,"outcome"?: string | null,"remind_at"?: string | null,"reminders"?: number,"seen_at"?: string | null,"snoozed_until"?: string | null
                  }
                  Relationships: []
                },"need_contacts": {
                  Row: {
                    "company": string,"created_at": string,"email": string,"id": string,"message": string,"name": string,"opportunity_id": string,"outreach_recipient_id": string | null,"phone": string | null
                  }
                  Insert: {
                    "company": string,"created_at"?: string,"email": string,"id"?: string,"message": string,"name": string,"opportunity_id": string,"outreach_recipient_id"?: string | null,"phone"?: string | null
                  }
                  Update: {
                    "company"?: string,"created_at"?: string,"email"?: string,"id"?: string,"message"?: string,"name"?: string,"opportunity_id"?: string,"outreach_recipient_id"?: string | null,"phone"?: string | null
                  }
                  Relationships: []
                },"need_matches": {
                  Row: {
                    "company_id": string,"created_at": string,"id": string,"need_campaign_id": string,"notified_at": string | null,"opportunity_id": string,"reasons": (string)[],"reminded_at": string | null,"score": number,"skip_reason": string | null,"status": string
                  }
                  Insert: {
                    "company_id": string,"created_at"?: string,"id"?: string,"need_campaign_id": string,"notified_at"?: string | null,"opportunity_id": string,"reasons"?: (string)[],"reminded_at"?: string | null,"score": number,"skip_reason"?: string | null,"status"?: string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"id"?: string,"need_campaign_id"?: string,"notified_at"?: string | null,"opportunity_id"?: string,"reasons"?: (string)[],"reminded_at"?: string | null,"score"?: number,"skip_reason"?: string | null,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "need_matches_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "need_matches_need_campaign_id_fkey"
      columns: ["need_campaign_id"]
isOneToOne: false
      referencedRelation: "need_campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "need_matches_opportunity_id_fkey"
      columns: ["opportunity_id"]
isOneToOne: false
      referencedRelation: "opportunities"
      referencedColumns: ["id"]
    }
                  ]
                },"pipeline_reminders": {
                  Row: {
                    "due_on": string,"pipeline_item_id": string,"sent_at": string
                  }
                  Insert: {
                    "due_on": string,"pipeline_item_id": string,"sent_at"?: string
                  }
                  Update: {
                    "due_on"?: string,"pipeline_item_id"?: string,"sent_at"?: string
                  }
                  Relationships: []
                },"user_visits": {
                  Row: {
                    "day": string,"user_id": string
                  }
                  Insert: {
                    "day": string,"user_id": string
                  }
                  Update: {
                    "day"?: string,"user_id"?: string
                  }
                  Relationships: []
                },"deadline_reminders": {
                  Row: {
                    "days_before": number,"opportunity_id": string,"sent_at": string,"user_id": string
                  }
                  Insert: {
                    "days_before": number,"opportunity_id": string,"sent_at"?: string,"user_id": string
                  }
                  Update: {
                    "days_before"?: number,"opportunity_id"?: string,"sent_at"?: string,"user_id"?: string
                  }
                  Relationships: []
                },"pioneer_rewards": {
                  Row: {
                    "applied_company_id": string | null,"granted_at": string,"pro_until": string,"reason": string | null,"user_id": string
                  }
                  Insert: {
                    "applied_company_id"?: string | null,"granted_at"?: string,"pro_until": string,"reason"?: string | null,"user_id": string
                  }
                  Update: {
                    "applied_company_id"?: string | null,"granted_at"?: string,"pro_until"?: string,"reason"?: string | null,"user_id"?: string
                  }
                  Relationships: []
                },"greetings": {
                  Row: {
                    "user_id": string,"occasion": string,"first_name": string | null,"sent_at": string | null,"created_at": string
                  }
                  Insert: {
                    "user_id": string,"occasion": string,"first_name"?: string | null,"sent_at"?: string | null,"created_at"?: string
                  }
                  Update: {
                    "user_id"?: string,"occasion"?: string,"first_name"?: string | null,"sent_at"?: string | null,"created_at"?: string
                  }
                  Relationships: []
                },"gifts": {
                  Row: {
                    "company_id": string,"occasion": string,"claimed_by": string | null,"claimed_at": string,"detail": Json
                  }
                  Insert: {
                    "company_id": string,"occasion": string,"claimed_by"?: string | null,"claimed_at"?: string,"detail"?: Json
                  }
                  Update: {
                    "company_id"?: string,"occasion"?: string,"claimed_by"?: string | null,"claimed_at"?: string,"detail"?: Json
                  }
                  Relationships: []
                },"reengagement_sends": {
                  Row: {
                    "id": string,"sent_at": string,"sent_by": string | null,"user_id": string
                  }
                  Insert: {
                    "id"?: string,"sent_at"?: string,"sent_by"?: string | null,"user_id": string
                  }
                  Update: {
                    "id"?: string,"sent_at"?: string,"sent_by"?: string | null,"user_id"?: string
                  }
                  Relationships: []
                },"visibility_boosts": {
                  Row: {
                    "id": string,"company_id": string,"target": string,"opportunity_id": string | null,"daily_presentations": number,"featured_days": number,"duration_days": number,"price_ht": number,"free_launch": boolean,"status": string,"starts_at": string | null,"ends_at": string | null,"featured_until": string | null,"requested_by": string | null,"reviewed_by": string | null,"reviewed_at": string | null,"note": string | null,"created_at": string,"targeting": Json,"included_presentations": number,"objective": string | null,"ad_title": string | null,"ad_signer": string | null,"ad_proof": string | null,"ad_offer": string | null,"ad_points": string[],"ad_text": string | null,"ad_status": string | null,"ad_review_note": string | null,"ad_reviewed_at": string | null,"guarantee_extended_days": number,"discount_percent": number,"stripe_session_id": string | null,"paid_at": string | null
                  }
                  Insert: {
                    "id"?: string,"company_id": string,"target": string,"opportunity_id"?: string | null,"daily_presentations"?: number,"featured_days"?: number,"duration_days"?: number,"price_ht"?: number,"free_launch"?: boolean,"status"?: string,"starts_at"?: string | null,"ends_at"?: string | null,"featured_until"?: string | null,"requested_by"?: string | null,"reviewed_by"?: string | null,"reviewed_at"?: string | null,"note"?: string | null,"created_at"?: string,"targeting"?: Json,"included_presentations"?: number,"objective"?: string | null,"ad_title"?: string | null,"ad_signer"?: string | null,"ad_proof"?: string | null,"ad_offer"?: string | null,"ad_points"?: string[],"ad_text"?: string | null,"ad_status"?: string | null,"ad_review_note"?: string | null,"ad_reviewed_at"?: string | null,"guarantee_extended_days"?: number,"discount_percent"?: number,"stripe_session_id"?: string | null,"paid_at"?: string | null
                  }
                  Update: {
                    "id"?: string,"company_id"?: string,"target"?: string,"opportunity_id"?: string | null,"daily_presentations"?: number,"featured_days"?: number,"duration_days"?: number,"price_ht"?: number,"free_launch"?: boolean,"status"?: string,"starts_at"?: string | null,"ends_at"?: string | null,"featured_until"?: string | null,"requested_by"?: string | null,"reviewed_by"?: string | null,"reviewed_at"?: string | null,"note"?: string | null,"created_at"?: string,"targeting"?: Json,"included_presentations"?: number,"objective"?: string | null,"ad_title"?: string | null,"ad_signer"?: string | null,"ad_proof"?: string | null,"ad_offer"?: string | null,"ad_points"?: string[],"ad_text"?: string | null,"ad_status"?: string | null,"ad_review_note"?: string | null,"ad_reviewed_at"?: string | null,"guarantee_extended_days"?: number,"discount_percent"?: number,"stripe_session_id"?: string | null,"paid_at"?: string | null
                  }
                  Relationships: []
                },"boost_presentations": {
                  Row: {
                    "id": string,"boost_id": string,"presented_to": string | null,"prospect_id": string | null,"channel": string,"created_at": string
                  }
                  Insert: {
                    "id"?: string,"boost_id": string,"presented_to"?: string | null,"prospect_id"?: string | null,"channel"?: string,"created_at"?: string
                  }
                  Update: {
                    "id"?: string,"boost_id"?: string,"presented_to"?: string | null,"prospect_id"?: string | null,"channel"?: string,"created_at"?: string
                  }
                  Relationships: []
                },"testimonials": {
                  Row: {
                    "author_name": string,"author_role": string | null,"company_id": string | null,"company_name": string | null,"consent_publish": boolean,"created_at": string,"id": string,"quote": string | null,"rating": number | null,"reviewed_at": string | null,"reviewed_by": string | null,"status": string,"updated_at": string,"user_id": string
                  }
                  Insert: {
                    "author_name": string,"author_role"?: string | null,"company_id"?: string | null,"company_name"?: string | null,"consent_publish"?: boolean,"created_at"?: string,"id"?: string,"quote"?: string | null,"rating"?: number | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "author_name"?: string,"author_role"?: string | null,"company_id"?: string | null,"company_name"?: string | null,"consent_publish"?: boolean,"created_at"?: string,"id"?: string,"quote"?: string | null,"rating"?: number | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: []
                },"testimonial_requests": {
                  Row: {
                    "sends": number,"sent_at": string,"user_id": string
                  }
                  Insert: {
                    "sends"?: number,"sent_at"?: string,"user_id": string
                  }
                  Update: {
                    "sends"?: number,"sent_at"?: string,"user_id"?: string
                  }
                  Relationships: []
                },"need_reminders": {
                  Row: {
                    "kind": string,"opportunity_id": string,"sent_at": string
                  }
                  Insert: {
                    "kind": string,"opportunity_id": string,"sent_at"?: string
                  }
                  Update: {
                    "kind"?: string,"opportunity_id"?: string,"sent_at"?: string
                  }
                  Relationships: []
                },"notifications": {
                  Row: {
                    "body": string | null,"created_at": string,"id": string,"link": string | null,"read_at": string | null,"title": string,"type": string,"user_id": string
                  }
                  Insert: {
                    "body"?: string | null,"created_at"?: string,"id"?: string,"link"?: string | null,"read_at"?: string | null,"title": string,"type": string,"user_id": string
                  }
                  Update: {
                    "body"?: string | null,"created_at"?: string,"id"?: string,"link"?: string | null,"read_at"?: string | null,"title"?: string,"type"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"opportunities": {
                  Row: {
                    "budget_max": number | null,"budget_min": number | null,"budget_visible": boolean,"city": string | null,"closed_at": string | null,"company_id": string | null,"constraints": string | null,"contact_name": string | null,"cpv_codes": (string)[],"created_at": string,"created_by": string | null,"criteria": string | null,"dedup_key": string | null,"department_code": string | null,"description": string,"duplicate_of": string | null,"external_buyer_name": string | null,"external_reference": string | null,"id": string,"is_demo": boolean,"keywords": (string)[],"lat": number | null,"lng": number | null,"max_suppliers": number | null,"moderation_note": string | null,"origin": Database["public"]['Enums']["opportunity_origin"],"outcome": Database["public"]['Enums']["opportunity_outcome"] | null,"outcome_note": string | null,"postal_code": string | null,"published_at": string | null,"publisher_attested_at": string | null,"region": string | null,"response_deadline": string | null,"search_head": string | null,"search_vector": unknown,"sector_checked_at": string | null,"sector_slug": string | null,"selected_proposal_id": string | null,"services": string | null,"skills": (string)[],"start_date": string | null,"status": Database["public"]['Enums']["opportunity_status"],"summary": string | null,"target_company_size": Database["public"]['Enums']["company_size"] | null,"title": string,"type": Database["public"]['Enums']["opportunity_type"],"updated_at": string,"visibility": Database["public"]['Enums']["opportunity_visibility"]
                  }
                  Insert: {
                    "budget_max"?: number | null,"budget_min"?: number | null,"budget_visible"?: boolean,"city"?: string | null,"closed_at"?: string | null,"company_id"?: string | null,"constraints"?: string | null,"contact_name"?: string | null,"cpv_codes"?: (string)[],"created_at"?: string,"created_by"?: string | null,"criteria"?: string | null,"dedup_key"?: string | null,"department_code"?: string | null,"description": string,"duplicate_of"?: string | null,"external_buyer_name"?: string | null,"external_reference"?: string | null,"id"?: string,"is_demo"?: boolean,"keywords"?: (string)[],"lat"?: number | null,"lng"?: number | null,"max_suppliers"?: number | null,"moderation_note"?: string | null,"origin"?: Database["public"]['Enums']["opportunity_origin"],"outcome"?: Database["public"]['Enums']["opportunity_outcome"] | null,"outcome_note"?: string | null,"postal_code"?: string | null,"published_at"?: string | null,"publisher_attested_at"?: string | null,"region"?: string | null,"response_deadline"?: string | null,"search_vector"?: unknown,"sector_checked_at"?: string | null,"sector_slug"?: string | null,"selected_proposal_id"?: string | null,"services"?: string | null,"skills"?: (string)[],"start_date"?: string | null,"status"?: Database["public"]['Enums']["opportunity_status"],"summary"?: string | null,"target_company_size"?: Database["public"]['Enums']["company_size"] | null,"title": string,"type": Database["public"]['Enums']["opportunity_type"],"updated_at"?: string,"visibility"?: Database["public"]['Enums']["opportunity_visibility"]
                  }
                  Update: {
                    "budget_max"?: number | null,"budget_min"?: number | null,"budget_visible"?: boolean,"city"?: string | null,"closed_at"?: string | null,"company_id"?: string | null,"constraints"?: string | null,"contact_name"?: string | null,"cpv_codes"?: (string)[],"created_at"?: string,"created_by"?: string | null,"criteria"?: string | null,"dedup_key"?: string | null,"department_code"?: string | null,"description"?: string,"duplicate_of"?: string | null,"external_buyer_name"?: string | null,"external_reference"?: string | null,"id"?: string,"is_demo"?: boolean,"keywords"?: (string)[],"lat"?: number | null,"lng"?: number | null,"max_suppliers"?: number | null,"moderation_note"?: string | null,"origin"?: Database["public"]['Enums']["opportunity_origin"],"outcome"?: Database["public"]['Enums']["opportunity_outcome"] | null,"outcome_note"?: string | null,"postal_code"?: string | null,"published_at"?: string | null,"publisher_attested_at"?: string | null,"region"?: string | null,"response_deadline"?: string | null,"search_vector"?: unknown,"sector_checked_at"?: string | null,"sector_slug"?: string | null,"selected_proposal_id"?: string | null,"services"?: string | null,"skills"?: (string)[],"start_date"?: string | null,"status"?: Database["public"]['Enums']["opportunity_status"],"summary"?: string | null,"target_company_size"?: Database["public"]['Enums']["company_size"] | null,"title"?: string,"type"?: Database["public"]['Enums']["opportunity_type"],"updated_at"?: string,"visibility"?: Database["public"]['Enums']["opportunity_visibility"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "opportunities_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "opportunities_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "opportunities_department_code_fkey"
      columns: ["department_code"]
isOneToOne: false
      referencedRelation: "departments"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "opportunities_duplicate_of_fkey"
      columns: ["duplicate_of"]
isOneToOne: false
      referencedRelation: "opportunities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "opportunities_sector_slug_fkey"
      columns: ["sector_slug"]
isOneToOne: false
      referencedRelation: "sectors"
      referencedColumns: ["slug"]
    },{
      foreignKeyName: "opportunities_selected_proposal_fk"
      columns: ["selected_proposal_id"]
isOneToOne: false
      referencedRelation: "proposals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "opportunities_type_fkey"
      columns: ["type"]
isOneToOne: false
      referencedRelation: "opportunity_types"
      referencedColumns: ["code"]
    }
                  ]
                },"opportunity_documents": {
                  Row: {
                    "created_at": string,"file_name": string,"id": string,"mime_type": string,"opportunity_id": string,"size_bytes": number,"storage_path": string,"uploaded_by": string | null
                  }
                  Insert: {
                    "created_at"?: string,"file_name": string,"id"?: string,"mime_type": string,"opportunity_id": string,"size_bytes": number,"storage_path": string,"uploaded_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"file_name"?: string,"id"?: string,"mime_type"?: string,"opportunity_id"?: string,"size_bytes"?: number,"storage_path"?: string,"uploaded_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "opportunity_documents_opportunity_id_fkey"
      columns: ["opportunity_id"]
isOneToOne: false
      referencedRelation: "opportunities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "opportunity_documents_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"opportunity_sources": {
                  Row: {
                    "content_hash": string | null,"external_id": string | null,"imported_at": string,"imported_by": string | null,"is_primary": boolean,"last_verified_at": string | null,"opportunity_id": string,"original_url": string,"source_id": string,"source_published_at": string | null,"source_updated_at": string | null,"verification_status": string
                  }
                  Insert: {
                    "content_hash"?: string | null,"external_id"?: string | null,"imported_at"?: string,"imported_by"?: string | null,"is_primary"?: boolean,"last_verified_at"?: string | null,"opportunity_id": string,"original_url": string,"source_id": string,"source_published_at"?: string | null,"source_updated_at"?: string | null,"verification_status"?: string
                  }
                  Update: {
                    "content_hash"?: string | null,"external_id"?: string | null,"imported_at"?: string,"imported_by"?: string | null,"is_primary"?: boolean,"last_verified_at"?: string | null,"opportunity_id"?: string,"original_url"?: string,"source_id"?: string,"source_published_at"?: string | null,"source_updated_at"?: string | null,"verification_status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "opportunity_sources_imported_by_fkey"
      columns: ["imported_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "opportunity_sources_opportunity_id_fkey"
      columns: ["opportunity_id"]
isOneToOne: false
      referencedRelation: "opportunities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "opportunity_sources_source_id_fkey"
      columns: ["source_id"]
isOneToOne: false
      referencedRelation: "external_sources"
      referencedColumns: ["id"]
    }
                  ]
                },"opportunity_types": {
                  Row: {
                    "accepts_proposals": boolean,"code": Database["public"]['Enums']["opportunity_type"],"description": string,"is_external": boolean,"label": string,"sort_order": number
                  }
                  Insert: {
                    "accepts_proposals"?: boolean,"code": Database["public"]['Enums']["opportunity_type"],"description": string,"is_external"?: boolean,"label": string,"sort_order"?: number
                  }
                  Update: {
                    "accepts_proposals"?: boolean,"code"?: Database["public"]['Enums']["opportunity_type"],"description"?: string,"is_external"?: boolean,"label"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    
                  ]
                },"outreach_campaigns": {
                  Row: {
                    "campaign_date": string,"boost_id": string | null,"created_at": string,"dry_run": boolean,"error": string | null,"id": string,"intro_template": string,"kind": string,"launched_by": string | null,"min_score": number,"opportunity_id": string | null,"report": string | null,"sent_at": string | null,"stats": NonNullable<Json>,"status": string,"subject_template": string,"updated_at": string,"validated_at": string | null,"validated_by": string | null
                  }
                  Insert: {
                    "campaign_date": string,"boost_id"?: string | null,"created_at"?: string,"dry_run"?: boolean,"error"?: string | null,"id"?: string,"intro_template": string,"kind"?: string,"launched_by"?: string | null,"min_score": number,"opportunity_id"?: string | null,"report"?: string | null,"sent_at"?: string | null,"stats"?: NonNullable<Json>,"status"?: string,"subject_template": string,"updated_at"?: string,"validated_at"?: string | null,"validated_by"?: string | null
                  }
                  Update: {
                    "campaign_date"?: string,"boost_id"?: string | null,"created_at"?: string,"dry_run"?: boolean,"error"?: string | null,"id"?: string,"intro_template"?: string,"kind"?: string,"launched_by"?: string | null,"min_score"?: number,"opportunity_id"?: string | null,"report"?: string | null,"sent_at"?: string | null,"stats"?: NonNullable<Json>,"status"?: string,"subject_template"?: string,"updated_at"?: string,"validated_at"?: string | null,"validated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "outreach_campaigns_launched_by_fkey"
      columns: ["launched_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "outreach_campaigns_opportunity_id_fkey"
      columns: ["opportunity_id"]
isOneToOne: false
      referencedRelation: "opportunities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "outreach_campaigns_validated_by_fkey"
      columns: ["validated_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"outreach_discovery_runs": {
                  Row: {
                    "department_code": string,"error": string | null,"fetched": number,"id": string,"naf_code": string,"ran_at": string
                  }
                  Insert: {
                    "department_code": string,"error"?: string | null,"fetched"?: number,"id"?: string,"naf_code": string,"ran_at"?: string
                  }
                  Update: {
                    "department_code"?: string,"error"?: string | null,"fetched"?: number,"id"?: string,"naf_code"?: string,"ran_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"outreach_events": {
                  Row: {
                    "campaign_id": string | null,"created_at": string,"id": number,"meta": NonNullable<Json>,"opportunity_id": string | null,"recipient_id": string | null,"type": string,"user_id": string | null
                  }
                  Insert: {
                    "campaign_id"?: string | null,"created_at"?: string,"id"?: never,"meta"?: NonNullable<Json>,"opportunity_id"?: string | null,"recipient_id"?: string | null,"type": string,"user_id"?: string | null
                  }
                  Update: {
                    "campaign_id"?: string | null,"created_at"?: string,"id"?: never,"meta"?: NonNullable<Json>,"opportunity_id"?: string | null,"recipient_id"?: string | null,"type"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "outreach_events_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "outreach_campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "outreach_events_opportunity_id_fkey"
      columns: ["opportunity_id"]
isOneToOne: false
      referencedRelation: "opportunities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "outreach_events_recipient_id_fkey"
      columns: ["recipient_id"]
isOneToOne: false
      referencedRelation: "outreach_recipients"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "outreach_events_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"outreach_opportunity_states": {
                  Row: {
                    "content_hash": string,"first_seen_at": string,"last_campaign_id": string | null,"matches_count": number,"opportunity_id": string,"processed_at": string | null,"status": string,"target_naf": (string)[],"target_profiles": (string)[],"updated_at": string
                  }
                  Insert: {
                    "content_hash": string,"first_seen_at"?: string,"last_campaign_id"?: string | null,"matches_count"?: number,"opportunity_id": string,"processed_at"?: string | null,"status"?: string,"target_naf"?: (string)[],"target_profiles"?: (string)[],"updated_at"?: string
                  }
                  Update: {
                    "content_hash"?: string,"first_seen_at"?: string,"last_campaign_id"?: string | null,"matches_count"?: number,"opportunity_id"?: string,"processed_at"?: string | null,"status"?: string,"target_naf"?: (string)[],"target_profiles"?: (string)[],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "outreach_opportunity_states_opportunity_id_fkey"
      columns: ["opportunity_id"]
isOneToOne: true
      referencedRelation: "opportunities"
      referencedColumns: ["id"]
    }
                  ]
                },"opportunity_facts": {
                  Row: { "opportunity_id": string,"facts": Json | null,"checked_at": string }
                  Insert: { "opportunity_id": string,"facts"?: Json | null,"checked_at"?: string }
                  Update: { "opportunity_id"?: string,"facts"?: Json | null,"checked_at"?: string }
                  Relationships: []
                },"outreach_prospects": {
                  Row: {
                    "activity": string | null,"alt_names": (string)[],"alt_names_checked_at": string | null,"city": string | null,"contact_name": string | null,"contacts_count": number,"created_at": string,"department_code": string | null,"email": string | null,"email_source": string | null,"enriched_at": string | null,"enrichment_deferred_until": string | null,"enrichment_note": string | null,"enrichment_status": string,"excluded_reason": string | null,"icebreaker": string | null,"icebreaker_checked_at": string | null,"icebreaker_quote": string | null,"id": string,"intervention_zone": string,"is_individual_entrepreneur": boolean,"keywords": (string)[],"last_clicked_at": string | null,"last_contacted_at": string | null,"legal_basis": string,"linkprob2b_company_id": string | null,"naf_code": string | null,"naf_hint": string | null,"naf_label": string | null,"name": string,"postal_code": string | null,"public_awards_checked_at": string | null,"public_awards_count": number | null,"refreshed_at": string,"region": string | null,"sectors": (string)[],"services": (string)[],"siren": string | null,"siret": string | null,"size_range": string | null,"source": string,"source_ref": string | null,"status": string,"updated_at": string,"website": string | null,"phone": string | null
                  }
                  Insert: {
                    "activity"?: string | null,"alt_names"?: (string)[],"alt_names_checked_at"?: string | null,"city"?: string | null,"contact_name"?: string | null,"contacts_count"?: number,"created_at"?: string,"department_code"?: string | null,"email"?: string | null,"email_source"?: string | null,"enriched_at"?: string | null,"enrichment_deferred_until"?: string | null,"enrichment_note"?: string | null,"enrichment_status"?: string,"excluded_reason"?: string | null,"icebreaker"?: string | null,"icebreaker_checked_at"?: string | null,"icebreaker_quote"?: string | null,"id"?: string,"intervention_zone"?: string,"is_individual_entrepreneur"?: boolean,"keywords"?: (string)[],"last_clicked_at"?: string | null,"last_contacted_at"?: string | null,"legal_basis"?: string,"linkprob2b_company_id"?: string | null,"naf_code"?: string | null,"naf_hint"?: string | null,"naf_label"?: string | null,"name": string,"postal_code"?: string | null,"public_awards_checked_at"?: string | null,"public_awards_count"?: number | null,"refreshed_at"?: string,"region"?: string | null,"sectors"?: (string)[],"services"?: (string)[],"siren"?: string | null,"siret"?: string | null,"size_range"?: string | null,"source": string,"source_ref"?: string | null,"status"?: string,"updated_at"?: string,"website"?: string | null,"phone"?: string | null
                  }
                  Update: {
                    "activity"?: string | null,"alt_names"?: (string)[],"alt_names_checked_at"?: string | null,"city"?: string | null,"contact_name"?: string | null,"contacts_count"?: number,"created_at"?: string,"department_code"?: string | null,"email"?: string | null,"email_source"?: string | null,"enriched_at"?: string | null,"enrichment_deferred_until"?: string | null,"enrichment_note"?: string | null,"enrichment_status"?: string,"excluded_reason"?: string | null,"icebreaker"?: string | null,"icebreaker_checked_at"?: string | null,"icebreaker_quote"?: string | null,"id"?: string,"intervention_zone"?: string,"is_individual_entrepreneur"?: boolean,"keywords"?: (string)[],"last_clicked_at"?: string | null,"last_contacted_at"?: string | null,"legal_basis"?: string,"linkprob2b_company_id"?: string | null,"naf_code"?: string | null,"naf_hint"?: string | null,"naf_label"?: string | null,"name"?: string,"postal_code"?: string | null,"public_awards_checked_at"?: string | null,"public_awards_count"?: number | null,"refreshed_at"?: string,"region"?: string | null,"sectors"?: (string)[],"services"?: (string)[],"siren"?: string | null,"siret"?: string | null,"size_range"?: string | null,"source"?: string,"source_ref"?: string | null,"status"?: string,"updated_at"?: string,"website"?: string | null,"phone"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "outreach_prospects_linkprob2b_company_id_fkey"
      columns: ["linkprob2b_company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"outreach_recipient_opportunities": {
                  Row: {
                    "excluded": boolean,"opportunity_id": string,"position": number,"reasons": (string)[],"recipient_id": string,"score": number
                  }
                  Insert: {
                    "excluded"?: boolean,"opportunity_id": string,"position"?: number,"reasons"?: (string)[],"recipient_id": string,"score": number
                  }
                  Update: {
                    "excluded"?: boolean,"opportunity_id"?: string,"position"?: number,"reasons"?: (string)[],"recipient_id"?: string,"score"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "outreach_recipient_opportunities_opportunity_id_fkey"
      columns: ["opportunity_id"]
isOneToOne: false
      referencedRelation: "opportunities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "outreach_recipient_opportunities_recipient_id_fkey"
      columns: ["recipient_id"]
isOneToOne: false
      referencedRelation: "outreach_recipients"
      referencedColumns: ["id"]
    }
                  ]
                },"outreach_recipients": {
                  Row: {
                    "attempts": number,"replied_at": string | null,"refused_at": string | null,"variant": number | null,"sequence_step": number,"campaign_id": string,"clicked_at": string | null,"converted_at": string | null,"created_at": string,"email": string | null,"error": string | null,"gate_viewed_at": string | null,"id": string,"intro": string | null,"landing_viewed_at": string | null,"last_attempt_at": string | null,"logged_in_at": string | null,"login_clicked_at": string | null,"offer_accessed_at": string | null,"opened_at": string | null,"opportunity_viewed_at": string | null,"priority": number,"prospect_id": string,"provider_id": string | null,"reasons": (string)[],"score": number,"sent_at": string | null,"signed_up_at": string | null,"signup_clicked_at": string | null,"smtp_response": string | null,"status": string,"subject": string | null,"transport": string | null,"unsubscribed_at": string | null,"updated_at": string
                  }
                  Insert: {
                    "attempts"?: number,"replied_at"?: string | null,"refused_at"?: string | null,"variant"?: number | null,"sequence_step"?: number,"campaign_id": string,"clicked_at"?: string | null,"converted_at"?: string | null,"created_at"?: string,"email"?: string | null,"error"?: string | null,"gate_viewed_at"?: string | null,"id"?: string,"intro"?: string | null,"landing_viewed_at"?: string | null,"last_attempt_at"?: string | null,"logged_in_at"?: string | null,"login_clicked_at"?: string | null,"offer_accessed_at"?: string | null,"opened_at"?: string | null,"opportunity_viewed_at"?: string | null,"priority"?: number,"prospect_id": string,"provider_id"?: string | null,"reasons"?: (string)[],"score": number,"sent_at"?: string | null,"signed_up_at"?: string | null,"signup_clicked_at"?: string | null,"smtp_response"?: string | null,"status"?: string,"subject"?: string | null,"transport"?: string | null,"unsubscribed_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "attempts"?: number,"replied_at"?: string | null,"refused_at"?: string | null,"variant"?: number | null,"sequence_step"?: number,"campaign_id"?: string,"clicked_at"?: string | null,"converted_at"?: string | null,"created_at"?: string,"email"?: string | null,"error"?: string | null,"gate_viewed_at"?: string | null,"id"?: string,"intro"?: string | null,"landing_viewed_at"?: string | null,"last_attempt_at"?: string | null,"logged_in_at"?: string | null,"login_clicked_at"?: string | null,"offer_accessed_at"?: string | null,"opened_at"?: string | null,"opportunity_viewed_at"?: string | null,"priority"?: number,"prospect_id"?: string,"provider_id"?: string | null,"reasons"?: (string)[],"score"?: number,"sent_at"?: string | null,"signed_up_at"?: string | null,"signup_clicked_at"?: string | null,"smtp_response"?: string | null,"status"?: string,"subject"?: string | null,"transport"?: string | null,"unsubscribed_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "outreach_recipients_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "outreach_campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "outreach_recipients_prospect_id_fkey"
      columns: ["prospect_id"]
isOneToOne: false
      referencedRelation: "outreach_prospects"
      referencedColumns: ["id"]
    }
                  ]
                },"outreach_settings": {
                  Row: {
                    "daily_send_cap": number,"daily_send_target": number,"discovery_enabled": boolean,"dry_run": boolean,"enrichment_daily_limit": number,"enrichment_enabled": boolean,"hourly_send_cap": number,"id": boolean,"include_individual_entrepreneurs": boolean,"intro_template": string,"lookback_days": number,"max_contacts_per_30_days": number,"max_opportunities_per_email": number,"max_prospects_per_opportunity": number,"max_send_attempts": number,"min_days_before_deadline": number,"min_days_between_contacts": number,"min_score": number,"need_daily_send_cap": number,"reply_to": string | null,"require_validation": boolean,"send_interval_seconds": number,"send_lock_until": string | null,"send_ramp_enabled": boolean,"send_ramp_last_at": string | null,"send_ramp_target": number,"sender_name": string,"subject_template": string,"total_daily_send_cap": number,"updated_at": string,"updated_by": string | null
                  }
                  Insert: {
                    "daily_send_cap"?: number,"daily_send_target"?: number,"discovery_enabled"?: boolean,"dry_run"?: boolean,"enrichment_daily_limit"?: number,"enrichment_enabled"?: boolean,"hourly_send_cap"?: number,"id"?: boolean,"include_individual_entrepreneurs"?: boolean,"intro_template"?: string,"lookback_days"?: number,"max_contacts_per_30_days"?: number,"max_opportunities_per_email"?: number,"max_prospects_per_opportunity"?: number,"max_send_attempts"?: number,"min_days_before_deadline"?: number,"min_days_between_contacts"?: number,"min_score"?: number,"need_daily_send_cap"?: number,"reply_to"?: string | null,"require_validation"?: boolean,"send_interval_seconds"?: number,"send_lock_until"?: string | null,"send_ramp_enabled"?: boolean,"send_ramp_last_at"?: string | null,"send_ramp_target"?: number,"sender_name"?: string,"subject_template"?: string,"total_daily_send_cap"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "daily_send_cap"?: number,"daily_send_target"?: number,"discovery_enabled"?: boolean,"dry_run"?: boolean,"enrichment_daily_limit"?: number,"enrichment_enabled"?: boolean,"hourly_send_cap"?: number,"id"?: boolean,"include_individual_entrepreneurs"?: boolean,"intro_template"?: string,"lookback_days"?: number,"max_contacts_per_30_days"?: number,"max_opportunities_per_email"?: number,"max_prospects_per_opportunity"?: number,"max_send_attempts"?: number,"min_days_before_deadline"?: number,"min_days_between_contacts"?: number,"min_score"?: number,"need_daily_send_cap"?: number,"reply_to"?: string | null,"require_validation"?: boolean,"send_interval_seconds"?: number,"send_lock_until"?: string | null,"send_ramp_enabled"?: boolean,"send_ramp_last_at"?: string | null,"send_ramp_target"?: number,"sender_name"?: string,"subject_template"?: string,"total_daily_send_cap"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "outreach_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"outreach_suppressions": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"kind": string,"note": string | null,"reason": string,"value": string
                  }
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"kind": string,"note"?: string | null,"reason"?: string,"value": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"kind"?: string,"note"?: string | null,"reason"?: string,"value"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "outreach_suppressions_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"page_views": {
                  Row: {
                    "created_at": string,"device": string,"duration_ms": number,"id": number,"internal": boolean,"path": string,"referrer_host": string | null,"session_id": string,"source": string | null
                  }
                  Insert: {
                    "created_at"?: string,"device"?: string,"duration_ms"?: number,"id"?: never,"internal"?: boolean,"path": string,"referrer_host"?: string | null,"session_id": string,"source"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"device"?: string,"duration_ms"?: number,"id"?: never,"internal"?: boolean,"path"?: string,"referrer_host"?: string | null,"session_id"?: string,"source"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"application_journal": {
                  Row: {
                    "body": string,"company_id": string,"created_at": string,"id": string,"kind": string,"opportunity_id": string,"step": number | null,"user_id": string | null
                  }
                  Insert: {
                    "body": string,"company_id": string,"created_at"?: string,"id"?: string,"kind"?: string,"opportunity_id": string,"step"?: number | null,"user_id"?: string | null
                  }
                  Update: {
                    "body"?: string,"company_id"?: string,"created_at"?: string,"id"?: string,"kind"?: string,"opportunity_id"?: string,"step"?: number | null,"user_id"?: string | null
                  }
                  Relationships: []
                },"application_followers": {
                  Row: {
                    "added_by": string | null,"company_id": string,"created_at": string,"opportunity_id": string,"user_id": string
                  }
                  Insert: {
                    "added_by"?: string | null,"company_id": string,"created_at"?: string,"opportunity_id": string,"user_id": string
                  }
                  Update: {
                    "added_by"?: string | null,"company_id"?: string,"created_at"?: string,"opportunity_id"?: string,"user_id"?: string
                  }
                  Relationships: []
                },"application_prompts": {
                  Row: {
                    "answer": string,"created_at": string,"opportunity_id": string,"reason": string | null,"updated_at": string,"user_id": string
                  }
                  Insert: {
                    "answer": string,"created_at"?: string,"opportunity_id": string,"reason"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "answer"?: string,"created_at"?: string,"opportunity_id"?: string,"reason"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: []
                },"application_questions": {
                  Row: {
                    "answer": string,"company_id": string,"created_at": string,"id": string,"opportunity_id": string,"question": string,"user_id": string | null
                  }
                  Insert: {
                    "answer": string,"company_id": string,"created_at"?: string,"id"?: string,"opportunity_id": string,"question": string,"user_id"?: string | null
                  }
                  Update: {
                    "answer"?: string,"company_id"?: string,"created_at"?: string,"id"?: string,"opportunity_id"?: string,"question"?: string,"user_id"?: string | null
                  }
                  Relationships: []
                },"pipeline_items": {
                  Row: {
                    "award": Json | null,"award_checked_at": string | null,"brief_done": number[],"guide_done": number[],"journey": Json,"docs_done": number[],"draft": string | null,"memoir_data": Json | null,"submitted_at": string | null,"result_asked_at": string | null,"deadline_reminder_at": string | null,"result_email_at": string | null,"progress_nudges": number,"progress_nudged_at": string | null,"work_started_at": string | null,"company_id": string,"created_at": string,"estimated_value": number | null,"id": string,"next_action": string | null,"next_action_at": string | null,"notes": string | null,"opportunity_id": string,"stage": Database["public"]['Enums']["pipeline_stage"],"updated_at": string,"updated_by": string | null
                  }
                  Insert: {
                    "award"?: Json | null,"award_checked_at"?: string | null,"brief_done"?: number[],"guide_done"?: number[],"journey"?: Json,"docs_done"?: number[],"draft"?: string | null,"memoir_data"?: Json | null,"submitted_at"?: string | null,"result_asked_at"?: string | null,"deadline_reminder_at"?: string | null,"result_email_at"?: string | null,"progress_nudges"?: number,"progress_nudged_at"?: string | null,"work_started_at"?: string | null,"company_id": string,"created_at"?: string,"estimated_value"?: number | null,"id"?: string,"next_action"?: string | null,"next_action_at"?: string | null,"notes"?: string | null,"opportunity_id": string,"stage"?: Database["public"]['Enums']["pipeline_stage"],"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "award"?: Json | null,"award_checked_at"?: string | null,"brief_done"?: number[],"guide_done"?: number[],"journey"?: Json,"docs_done"?: number[],"draft"?: string | null,"memoir_data"?: Json | null,"submitted_at"?: string | null,"result_asked_at"?: string | null,"deadline_reminder_at"?: string | null,"result_email_at"?: string | null,"progress_nudges"?: number,"progress_nudged_at"?: string | null,"work_started_at"?: string | null,"company_id"?: string,"created_at"?: string,"estimated_value"?: number | null,"id"?: string,"next_action"?: string | null,"next_action_at"?: string | null,"notes"?: string | null,"opportunity_id"?: string,"stage"?: Database["public"]['Enums']["pipeline_stage"],"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "pipeline_items_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pipeline_items_opportunity_id_fkey"
      columns: ["opportunity_id"]
isOneToOne: false
      referencedRelation: "opportunities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pipeline_items_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"places": {
                  Row: {
                    "department_code": string,"department_name": string,"id": number,"insee_code": string | null,"lat": number,"lng": number,"name": string,"population": number | null,"postal_code": string,"region": string,"slug": string
                  }
                  Insert: {
                    "department_code": string,"department_name": string,"id"?: number,"insee_code"?: string | null,"lat": number,"lng": number,"name": string,"population"?: number | null,"postal_code": string,"region": string,"slug": string
                  }
                  Update: {
                    "department_code"?: string,"department_name"?: string,"id"?: number,"insee_code"?: string | null,"lat"?: number,"lng"?: number,"name"?: string,"population"?: number | null,"postal_code"?: string,"region"?: string,"slug"?: string
                  }
                  Relationships: [
                    
                  ]
                },"plans": {
                  Row: {
                    "code": string,"description": string | null,"features": NonNullable<Json>,"is_paid": boolean,"label": string,"monthly_price_cents": number | null,"sort_order": number
                  }
                  Insert: {
                    "code": string,"description"?: string | null,"features"?: NonNullable<Json>,"is_paid"?: boolean,"label": string,"monthly_price_cents"?: number | null,"sort_order"?: number
                  }
                  Update: {
                    "code"?: string,"description"?: string | null,"features"?: NonNullable<Json>,"is_paid"?: boolean,"label"?: string,"monthly_price_cents"?: number | null,"sort_order"?: number
                  }
                  Relationships: [
                    
                  ]
                },"awards": {
                  Row: {
                    "buyer_key": string | null,"buyer_name": string | null,"created_at": string,"department_code": string | null,"idweb": string,"market_type": string | null,"published_on": string,"region": string | null,"sector_slug": string | null,"title": string,"url": string | null,"winner_keys": string[],"winners": string[]
                  }
                  Insert: {
                    "buyer_name"?: string | null,"created_at"?: string,"department_code"?: string | null,"idweb": string,"market_type"?: string | null,"published_on": string,"region"?: string | null,"sector_slug"?: string | null,"title": string,"url"?: string | null,"winner_keys": string[],"winners": string[]
                  }
                  Update: {
                    "buyer_name"?: string | null,"created_at"?: string,"department_code"?: string | null,"idweb"?: string,"market_type"?: string | null,"published_on"?: string,"region"?: string | null,"sector_slug"?: string | null,"title"?: string,"url"?: string | null,"winner_keys"?: string[],"winners"?: string[]
                  }
                  Relationships: [
                    
                  ]
                },"osm_import_state": {
                  Row: { "added": number,"department_code": string,"done_at": string | null,"found": number }
                  Insert: { "added"?: number,"department_code": string,"done_at"?: string | null,"found"?: number }
                  Update: { "added"?: number,"department_code"?: string,"done_at"?: string | null,"found"?: number }
                  Relationships: []
                },"decp_sirets": {
                  Row: { "checked_at": string,"name": string | null,"nature": string | null,"siret": string }
                  Insert: { "checked_at"?: string,"name"?: string | null,"nature"?: string | null,"siret": string }
                  Update: { "checked_at"?: string,"name"?: string | null,"nature"?: string | null,"siret"?: string }
                  Relationships: []
                },"award_winner_links": {
                  Row: { "checked_at": string,"department_code": string | null,"prospect_id": string | null,"status": string,"winner_key": string }
                  Insert: { "checked_at"?: string,"department_code"?: string | null,"prospect_id"?: string | null,"status"?: string,"winner_key": string }
                  Update: { "checked_at"?: string,"department_code"?: string | null,"prospect_id"?: string | null,"status"?: string,"winner_key"?: string }
                  Relationships: []
                },"award_optouts": {
                  Row: {
                    "created_at": string,"reason": string | null,"winner_key": string
                  }
                  Insert: {
                    "created_at"?: string,"reason"?: string | null,"winner_key": string
                  }
                  Update: {
                    "created_at"?: string,"reason"?: string | null,"winner_key"?: string
                  }
                  Relationships: [
                    
                  ]
                },"platform_settings": {
                  Row: {
                    "description": string | null,"key": string,"updated_at": string,"updated_by": string | null,"value": NonNullable<Json>
                  }
                  Insert: {
                    "description"?: string | null,"key": string,"updated_at"?: string,"updated_by"?: string | null,"value": NonNullable<Json>
                  }
                  Update: {
                    "description"?: string | null,"key"?: string,"updated_at"?: string,"updated_by"?: string | null,"value"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "platform_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"proposal_documents": {
                  Row: {
                    "created_at": string,"file_name": string,"id": string,"mime_type": string,"proposal_id": string,"size_bytes": number,"storage_path": string,"uploaded_by": string | null
                  }
                  Insert: {
                    "created_at"?: string,"file_name": string,"id"?: string,"mime_type": string,"proposal_id": string,"size_bytes": number,"storage_path": string,"uploaded_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"file_name"?: string,"id"?: string,"mime_type"?: string,"proposal_id"?: string,"size_bytes"?: number,"storage_path"?: string,"uploaded_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "proposal_documents_proposal_id_fkey"
      columns: ["proposal_id"]
isOneToOne: false
      referencedRelation: "proposals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "proposal_documents_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"proposal_evaluations": {
                  Row: {
                    "buyer_company_id": string,"note": string | null,"proposal_id": string,"score": number | null,"updated_at": string,"updated_by": string | null
                  }
                  Insert: {
                    "buyer_company_id": string,"note"?: string | null,"proposal_id": string,"score"?: number | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "buyer_company_id"?: string,"note"?: string | null,"proposal_id"?: string,"score"?: number | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "proposal_evaluations_buyer_company_id_fkey"
      columns: ["buyer_company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "proposal_evaluations_proposal_id_fkey"
      columns: ["proposal_id"]
isOneToOne: true
      referencedRelation: "proposals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "proposal_evaluations_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"proposals": {
                  Row: {
                    "additional_info": string | null,"buyer_note": string | null,"company_id": string,"id": string,"lead_time": string | null,"message": string,"opportunity_id": string,"price_amount": number | null,"price_currency": string,"price_details": string | null,"proposal_text": string | null,"status": Database["public"]['Enums']["proposal_status"],"submitted_at": string,"submitted_by": string | null,"updated_at": string,"valid_until": string | null
                  }
                  Insert: {
                    "additional_info"?: string | null,"buyer_note"?: string | null,"company_id": string,"id"?: string,"lead_time"?: string | null,"message": string,"opportunity_id": string,"price_amount"?: number | null,"price_currency"?: string,"price_details"?: string | null,"proposal_text"?: string | null,"status"?: Database["public"]['Enums']["proposal_status"],"submitted_at"?: string,"submitted_by"?: string | null,"updated_at"?: string,"valid_until"?: string | null
                  }
                  Update: {
                    "additional_info"?: string | null,"buyer_note"?: string | null,"company_id"?: string,"id"?: string,"lead_time"?: string | null,"message"?: string,"opportunity_id"?: string,"price_amount"?: number | null,"price_currency"?: string,"price_details"?: string | null,"proposal_text"?: string | null,"status"?: Database["public"]['Enums']["proposal_status"],"submitted_at"?: string,"submitted_by"?: string | null,"updated_at"?: string,"valid_until"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "proposals_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "proposals_opportunity_id_fkey"
      columns: ["opportunity_id"]
isOneToOne: false
      referencedRelation: "opportunities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "proposals_submitted_by_fkey"
      columns: ["submitted_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"rate_limits": {
                  Row: {
                    "count": number,"key": string,"window_start": string
                  }
                  Insert: {
                    "count"?: number,"key": string,"window_start": string
                  }
                  Update: {
                    "count"?: number,"key"?: string,"window_start"?: string
                  }
                  Relationships: [
                    
                  ]
                },"reports": {
                  Row: {
                    "created_at": string,"details": string | null,"id": string,"reason": string,"reporter_user_id": string | null,"resolution_note": string | null,"resolved_at": string | null,"resolved_by": string | null,"status": Database["public"]['Enums']["report_status"],"target_id": string,"target_type": Database["public"]['Enums']["report_target"]
                  }
                  Insert: {
                    "created_at"?: string,"details"?: string | null,"id"?: string,"reason": string,"reporter_user_id"?: string | null,"resolution_note"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"status"?: Database["public"]['Enums']["report_status"],"target_id": string,"target_type": Database["public"]['Enums']["report_target"]
                  }
                  Update: {
                    "created_at"?: string,"details"?: string | null,"id"?: string,"reason"?: string,"reporter_user_id"?: string | null,"resolution_note"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"status"?: Database["public"]['Enums']["report_status"],"target_id"?: string,"target_type"?: Database["public"]['Enums']["report_target"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "reports_reporter_user_id_fkey"
      columns: ["reporter_user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reports_resolved_by_fkey"
      columns: ["resolved_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"saved_searches": {
                  Row: {
                    "created_at": string,"id": string,"name": string,"query": NonNullable<Json>,"scope": string,"user_id": string
                  }
                  Insert: {
                    "created_at"?: string,"id"?: string,"name": string,"query"?: NonNullable<Json>,"scope"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string,"query"?: NonNullable<Json>,"scope"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "saved_searches_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"search_interpretations": {
                  Row: {
                    "created_at": string,"query_norm": string,"terms": (string)[],"understood": string | null
                  }
                  Insert: {
                    "created_at"?: string,"query_norm": string,"terms"?: (string)[],"understood"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"query_norm"?: string,"terms"?: (string)[],"understood"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"sectors": {
                  Row: {
                    "description": string | null,"is_active": boolean,"is_pilot_priority": boolean,"label": string,"slug": string,"sort_order": number
                  }
                  Insert: {
                    "description"?: string | null,"is_active"?: boolean,"is_pilot_priority"?: boolean,"label": string,"slug": string,"sort_order"?: number
                  }
                  Update: {
                    "description"?: string | null,"is_active"?: boolean,"is_pilot_priority"?: boolean,"label"?: string,"slug"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    
                  ]
                },"source_sync_runs": {
                  Row: {
                    "created": number,"duplicates": number,"errors": NonNullable<Json>,"expired": number,"fetched": number,"finished_at": string | null,"id": string,"sample": Json | null,"skipped": number,"source_id": string,"started_at": string,"status": string,"trigger": string,"triggered_by": string | null,"unchanged": number,"updated": number
                  }
                  Insert: {
                    "created"?: number,"duplicates"?: number,"errors"?: NonNullable<Json>,"expired"?: number,"fetched"?: number,"finished_at"?: string | null,"id"?: string,"sample"?: Json | null,"skipped"?: number,"source_id": string,"started_at"?: string,"status"?: string,"trigger"?: string,"triggered_by"?: string | null,"unchanged"?: number,"updated"?: number
                  }
                  Update: {
                    "created"?: number,"duplicates"?: number,"errors"?: NonNullable<Json>,"expired"?: number,"fetched"?: number,"finished_at"?: string | null,"id"?: string,"sample"?: Json | null,"skipped"?: number,"source_id"?: string,"started_at"?: string,"status"?: string,"trigger"?: string,"triggered_by"?: string | null,"unchanged"?: number,"updated"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "source_sync_runs_source_id_fkey"
      columns: ["source_id"]
isOneToOne: false
      referencedRelation: "external_sources"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "source_sync_runs_triggered_by_fkey"
      columns: ["triggered_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"subscriptions": {
                  Row: {
                    "billing_interval": string | null,"cancel_at_period_end": boolean,"canceled_at": string | null,"company_id": string,"created_at": string,"founder": boolean,"currency": string | null,"current_period_end": string | null,"current_period_start": string | null,"ended_at": string | null,"id": string,"latest_invoice_id": string | null,"plan_code": string,"started_at": string | null,"status": string,"stripe_customer_id": string,"stripe_price_id": string | null,"stripe_subscription_id": string,"unit_amount_cents": number | null,"updated_at": string,"trial_end": string | null,"cancel_reason": string | null,"cancel_feedback": string | null
                  }
                  Insert: {
                    "billing_interval"?: string | null,"cancel_at_period_end"?: boolean,"canceled_at"?: string | null,"company_id": string,"created_at"?: string,"founder"?: boolean,"currency"?: string | null,"current_period_end"?: string | null,"current_period_start"?: string | null,"ended_at"?: string | null,"id"?: string,"latest_invoice_id"?: string | null,"plan_code": string,"started_at"?: string | null,"status": string,"stripe_customer_id": string,"stripe_price_id"?: string | null,"stripe_subscription_id": string,"unit_amount_cents"?: number | null,"updated_at"?: string,"trial_end"?: string | null,"cancel_reason"?: string | null,"cancel_feedback"?: string | null
                  }
                  Update: {
                    "billing_interval"?: string | null,"cancel_at_period_end"?: boolean,"canceled_at"?: string | null,"company_id"?: string,"created_at"?: string,"founder"?: boolean,"currency"?: string | null,"current_period_end"?: string | null,"current_period_start"?: string | null,"ended_at"?: string | null,"id"?: string,"latest_invoice_id"?: string | null,"plan_code"?: string,"started_at"?: string | null,"status"?: string,"stripe_customer_id"?: string,"stripe_price_id"?: string | null,"stripe_subscription_id"?: string,"unit_amount_cents"?: number | null,"updated_at"?: string,"trial_end"?: string | null,"cancel_reason"?: string | null,"cancel_feedback"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "subscriptions_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "subscriptions_plan_code_fkey"
      columns: ["plan_code"]
isOneToOne: false
      referencedRelation: "plans"
      referencedColumns: ["code"]
    }
                  ]
                },"users": {
                  Row: {
                    "created_at": string,"email": string,"full_name": string,"id": string,"is_internal": boolean,"is_demo": boolean,"job_title": string | null,"last_seen_at": string | null,"marketing_consent": boolean,"notify_email": boolean,"notify_prefs": Json,"phone": string | null,"signup_visit": string | null,"previous_visit_at": string | null,"avatar_path": string | null,"platform_role": Database["public"]['Enums']["platform_role"],"status": Database["public"]['Enums']["account_status"],"terms_accepted_at": string | null,"updated_at": string
                  }
                  Insert: {
                    "created_at"?: string,"email": string,"full_name"?: string,"id": string,"is_demo"?: boolean,"job_title"?: string | null,"last_seen_at"?: string | null,"marketing_consent"?: boolean,"notify_email"?: boolean,"notify_prefs"?: Json,"phone"?: string | null,"signup_visit"?: string | null,"previous_visit_at"?: string | null,"avatar_path"?: string | null,"platform_role"?: Database["public"]['Enums']["platform_role"],"status"?: Database["public"]['Enums']["account_status"],"terms_accepted_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"email"?: string,"full_name"?: string,"id"?: string,"is_internal"?: boolean,"is_demo"?: boolean,"job_title"?: string | null,"last_seen_at"?: string | null,"marketing_consent"?: boolean,"notify_email"?: boolean,"notify_prefs"?: Json,"phone"?: string | null,"signup_visit"?: string | null,"previous_visit_at"?: string | null,"avatar_path"?: string | null,"platform_role"?: Database["public"]['Enums']["platform_role"],"status"?: Database["public"]['Enums']["account_status"],"terms_accepted_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"veille_campaigns": {
                  Row: {
                    "completed_at": string | null,"created_at": string,"edition_date": string,"failed": number,"id": string,"kind": string,"note": string | null,"recipients": number,"sent": number,"skipped": number,"status": string,"updated_at": string
                  }
                  Insert: {
                    "completed_at"?: string | null,"created_at"?: string,"edition_date": string,"failed"?: number,"id"?: string,"kind": string,"note"?: string | null,"recipients"?: number,"sent"?: number,"skipped"?: number,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "completed_at"?: string | null,"created_at"?: string,"edition_date"?: string,"failed"?: number,"id"?: string,"kind"?: string,"note"?: string | null,"recipients"?: number,"sent"?: number,"skipped"?: number,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"veille_events": {
                  Row: {
                    "created_at": string,"id": number,"opportunity_id": string | null,"send_id": string,"type": string
                  }
                  Insert: {
                    "created_at"?: string,"id"?: never,"opportunity_id"?: string | null,"send_id": string,"type": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: never,"opportunity_id"?: string | null,"send_id"?: string,"type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "veille_events_opportunity_id_fkey"
      columns: ["opportunity_id"]
isOneToOne: false
      referencedRelation: "opportunities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "veille_events_send_id_fkey"
      columns: ["send_id"]
isOneToOne: false
      referencedRelation: "veille_sends"
      referencedColumns: ["id"]
    }
                  ]
                },"veille_preferences": {
                  Row: {
                    "consent_at": string | null,"consent_source": string | null,"created_at": string,"frequency": string,"keywords": (string)[],"regions": (string)[],"sectors": (string)[],"types": (Database["public"]['Enums']["opportunity_type"])[],"updated_at": string,"user_id": string
                  }
                  Insert: {
                    "consent_at"?: string | null,"consent_source"?: string | null,"created_at"?: string,"frequency"?: string,"keywords"?: (string)[],"regions"?: (string)[],"sectors"?: (string)[],"types"?: (Database["public"]['Enums']["opportunity_type"])[],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "consent_at"?: string | null,"consent_source"?: string | null,"created_at"?: string,"frequency"?: string,"keywords"?: (string)[],"regions"?: (string)[],"sectors"?: (string)[],"types"?: (Database["public"]['Enums']["opportunity_type"])[],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "veille_preferences_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"veille_sends": {
                  Row: {
                    "attempts": number,"campaign_id": string,"clicked_at": string | null,"created_at": string,"email": string,"error": string | null,"id": string,"news_key": string | null,"opened_at": string | null,"opportunity_ids": (string)[],"personalized": boolean,"sent_at": string | null,"status": string,"step": string | null,"subject": string | null,"token": string,"unsubscribed_at": string | null,"user_id": string
                  }
                  Insert: {
                    "attempts"?: number,"campaign_id": string,"clicked_at"?: string | null,"created_at"?: string,"email": string,"error"?: string | null,"id"?: string,"news_key"?: string | null,"opened_at"?: string | null,"opportunity_ids"?: (string)[],"personalized"?: boolean,"sent_at"?: string | null,"status"?: string,"step"?: string | null,"subject"?: string | null,"token"?: string,"unsubscribed_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "attempts"?: number,"campaign_id"?: string,"clicked_at"?: string | null,"created_at"?: string,"email"?: string,"error"?: string | null,"id"?: string,"news_key"?: string | null,"opened_at"?: string | null,"opportunity_ids"?: (string)[],"personalized"?: boolean,"sent_at"?: string | null,"status"?: string,"step"?: string | null,"subject"?: string | null,"token"?: string,"unsubscribed_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "veille_sends_campaign_id_fkey"
      columns: ["campaign_id"]
isOneToOne: false
      referencedRelation: "veille_campaigns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "veille_sends_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"weekly_recap_sends": {
                  Row: {
                    "created_at": string,"mentioned": Json,"user_id": string,"week_start": string
                  }
                  Insert: {
                    "created_at"?: string,"mentioned"?: Json,"user_id": string,"week_start": string
                  }
                  Update: {
                    "created_at"?: string,"mentioned"?: Json,"user_id"?: string,"week_start"?: string
                  }
                  Relationships: [
                    
                  ]
                },"veille_suppressions": {
                  Row: {
                    "created_at": string,"email": string,"reason": string
                  }
                  Insert: {
                    "created_at"?: string,"email": string,"reason": string
                  }
                  Update: {
                    "created_at"?: string,"email"?: string,"reason"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            "page_views_human": {
              Row: {
                "created_at": string,"device": string,"duration_ms": number,"id": number,"path": string,"referrer_host": string | null,"session_id": string,"source": string | null
              }
              Relationships: []
            }
          }
          Functions: {
          "opportunities_without_facts": { Args: { "p_limit"?: number, "p_source"?: string }, Returns: { "opportunity_id": string, "original_url": string }[] },
"import_osm_prospects": { Args: { "batch": Json }; Returns: Json },
            "admin_evolution":
{ Args: { "p_since": string; "p_step": string }; Returns: { "bucket": string; "inscriptions": number; "entreprises": number; "visites": number; "actifs": number; "revenants": number; "candidatures": number; "messages": number; "revenus_cents": number }[]
                           },
            "claim_brief_generation":
{ Args: { "p_opportunity_id": string }; Returns: boolean
                           },
            "company_followers_count":
{ Args: { "p_company_id": string }; Returns: number
                           },
"accept_pending_invitations":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"admin_audience_detail":
{ Args: { "p_days"?: number }; Returns: Json
                           },
"admin_audience_stats":
{ Args: { "p_days"?: number }; Returns: Json
                           },
"admin_billing_stats":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_create_external_opportunity":
{ Args: { "p_city": string,"p_department_code": string,"p_description": string,"p_external_buyer_name": string,"p_external_id": string,"p_is_demo"?: boolean,"p_original_url": string,"p_response_deadline": string,"p_sector_slug": string,"p_source_id": string,"p_source_published_at": string,"p_summary": string,"p_title": string,"p_type": Database["public"]['Enums']["opportunity_type"] }; Returns: string
                           },
"admin_get_reported_message":
{ Args: { "p_report_id": string }; Returns: {
              "body": string,"created_at": string,"id": string,"sender_company": string
            }[]
                           },
"admin_opportunity_overview":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_proposals_overview":
{ Args: { "p_limit"?: number,"p_status"?: Database["public"]['Enums']["proposal_status"] }; Returns: {
              "buyer_name": string,"documents": number,"id": string,"is_demo": boolean,"opportunity_id": string,"opportunity_status": Database["public"]['Enums']["opportunity_status"],"opportunity_title": string,"status": Database["public"]['Enums']["proposal_status"],"submitted_at": string,"supplier_name": string,"supplier_slug": string,"updated_at": string
            }[]
                           },
"admin_seo_snapshot":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_set_company_status":
{ Args: { "p_company_id": string,"p_reason": string,"p_status": Database["public"]['Enums']["company_status"] }; Returns: undefined
                           },
"admin_set_user_role":
{ Args: { "p_role": Database["public"]['Enums']["platform_role"],"p_user_id": string }; Returns: undefined
                           },
"admin_set_user_status":
{ Args: { "p_reason": string,"p_status": Database["public"]['Enums']["account_status"],"p_user_id": string }; Returns: undefined
                           },
"admin_source_stats":
{ Args: Record<PropertyKey, never>; Returns: {
              "expired": number,"published": number,"source_id": string,"total": number
            }[]
                           },
"admin_stats":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_update_setting":
{ Args: { "p_key": string,"p_value": Json }; Returns: undefined
                           },
"admin_update_source_settings":
{ Args: { "p_config": Json,"p_id": string,"p_is_active": boolean,"p_sync_frequency": string }; Returns: undefined
                           },
"admin_upsert_external_source":
{ Args: { "p_base_url": string,"p_description": string,"p_id": string,"p_import_method": string,"p_legal_validation_confirmed"?: boolean,"p_license": string,"p_name": string,"p_notes": string,"p_status": Database["public"]['Enums']["source_status"],"p_terms_url": string }; Returns: string
                           },
"admin_verify_company":
{ Args: { "p_company_id": string,"p_note": string,"p_verified": boolean }; Returns: undefined
                           },
"admin_verify_external_opportunity":
{ Args: { "p_opportunity_id": string,"p_verification_status": string }; Returns: undefined
                           },
"advance_pipeline":
{ Args: { "p_company_id": string,"p_opportunity_id": string,"p_stage": Database["public"]['Enums']["pipeline_stage"] }; Returns: undefined
                           },
"alert_digest_matches":
{ Args: { "p_alert_id": string,"p_since": string }; Returns: {
              "id": string,"published_at": string,"title": string,"total": number
            }[]
                           },
"refresh_term_trades":
{ Args: { "p_days"?: number }; Returns: number
                           },
"assert_open_internal_opportunity":
{ Args: { "p_company_id": string,"p_opportunity_id": string }; Returns: {
              "budget_max": number | null,
"budget_min": number | null,
"budget_visible": boolean,
"city": string | null,
"closed_at": string | null,
"company_id": string | null,
"constraints": string | null,
"contact_name": string | null,
"cpv_codes": (string)[],
"created_at": string,
"created_by": string | null,
"criteria": string | null,
"dedup_key": string | null,
"department_code": string | null,
"description": string,
"duplicate_of": string | null,
"external_buyer_name": string | null,
"external_reference": string | null,
"id": string,
"is_demo": boolean,
"keywords": (string)[],
"lat": number | null,
"lng": number | null,
"max_suppliers": number | null,
"moderation_note": string | null,
"origin": Database["public"]['Enums']["opportunity_origin"],
"outcome": Database["public"]['Enums']["opportunity_outcome"] | null,
"outcome_note": string | null,
"postal_code": string | null,
"published_at": string | null,
"publisher_attested_at": string | null,
"region": string | null,
"response_deadline": string | null,
"search_vector": unknown,
"sector_slug": string | null,
"selected_proposal_id": string | null,
"services": string | null,
"skills": (string)[],
"start_date": string | null,
"status": Database["public"]['Enums']["opportunity_status"],
"summary": string | null,
"target_company_size": Database["public"]['Enums']["company_size"] | null,
"title": string,
"type": Database["public"]['Enums']["opportunity_type"],
"updated_at": string,
"visibility": Database["public"]['Enums']["opportunity_visibility"]
            }
                          SetofOptions: {
        from: "*"
        to: "opportunities"
        isOneToOne: true
        isSetofReturn: false
      } },
"audience_window":
{ Args: { "p_from": string,"p_to": string }; Returns: Json
                           },
"bootstrap_super_admin":
{ Args: { "p_email": string }; Returns: boolean
                           },
"buyer_opportunities":
{ Args: { "p_limit"?: number,"p_slug": string }; Returns: {
              "buyer_name": string,"city": string,"department_code": string,"id": string,"is_open": boolean,"published_at": string,"region": string,"response_deadline": string,"sector_slug": string,"title": string
            }[]
                           },
"buyer_set_interest_status":
{ Args: { "p_interest_id": string,"p_message"?: string,"p_status": Database["public"]['Enums']["interest_status"] }; Returns: undefined
                           },
"buyer_set_proposal_status":
{ Args: { "p_message"?: string,"p_proposal_id": string,"p_status": Database["public"]['Enums']["proposal_status"] }; Returns: undefined
                           },
"buyer_slug":
{ Args: { "p": string }; Returns: string
                           },
"can_view_opportunity":
{ Args: { "p_opportunity_id": string }; Returns: boolean
                           },
"can_view_proposal":
{ Args: { "p_proposal_id": string }; Returns: boolean
                           },
"close_opportunity":
{ Args: { "p_note"?: string,"p_opportunity_id": string,"p_outcome": Database["public"]['Enums']["opportunity_outcome"],"p_selected_proposal_id"?: string }; Returns: undefined
                           },
"company_has_feature":
{ Args: { "p_company_id": string,"p_key": string }; Returns: boolean
                           },
"company_plan":
{ Args: { "p_company_id": string }; Returns: string
                           },"free_launch":
{ Args: never; Returns: boolean
                           },
"free_until":
{ Args: never; Returns: string | null
                           },
"campaign_discount":
{ Args: { "p_company_id": string }; Returns: number
                           },
"company_usage":
{ Args: { "p_company_id": string }; Returns: Json
                           },
"create_company":
{ Args: { "p_city"?: string,"p_description"?: string,"p_kind": Database["public"]['Enums']["company_kind"],"p_name": string,"p_postal_code"?: string,"p_sectors"?: (string)[],"p_siren"?: string,"p_size"?: Database["public"]['Enums']["company_size"],"p_skills"?: (string)[],"p_tagline"?: string,"p_website"?: string }; Returns: string
                           },
"create_report":
{ Args: { "p_details": string,"p_reason": string,"p_target_id": string,"p_target_type": Database["public"]['Enums']["report_target"] }; Returns: string
                           },
"dispatch_immediate_alerts":
{ Args: { "p_opportunity_id": string }; Returns: number
                           },
"distance_km":
{ Args: { "lat1": number,"lat2": number,"lng1": number,"lng2": number }; Returns: number
                           },
"enforce_rate_limit":
{ Args: { "p_max": number,"p_scope": string,"p_window_seconds": number }; Returns: undefined
                           },
"archive_republished_duplicates":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"expire_opportunities":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"export_my_data":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"express_interest":
{ Args: { "p_company_id": string,"p_message"?: string,"p_opportunity_id": string }; Returns: string
                           },
"growth_metrics":
{ Args: { "p_from": string,"p_to": string }; Returns: Json
                           },
"hit_rate_limit":
{ Args: { "p_key": string,"p_max": number,"p_window_seconds": number }; Returns: boolean
                           },
"in_trusted_context":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"invite_company_member":
{ Args: { "p_company_id": string,"p_email": string,"p_role": Database["public"]['Enums']["company_role"] }; Returns: string
                           },
"is_active_user":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_company_active":
{ Args: { "p_company_id": string }; Returns: boolean
                           },
"is_company_admin":
{ Args: { "p_company_id": string }; Returns: boolean
                           },
"is_company_member":
{ Args: { "p_company_id": string }; Returns: boolean
                           },
"is_conversation_participant":
{ Args: { "p_conversation_id": string }; Returns: boolean
                           },
"is_opportunity_owner":
{ Args: { "p_opportunity_id": string }; Returns: boolean
                           },
"is_staff":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_super_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"log_audit":
{ Args: { "p_action": string,"p_entity_id": string,"p_entity_type": string,"p_metadata"?: Json }; Returns: undefined
                           },
"conversations_last_seen":
{ Args: { "p_conversation_ids": string[] }; Returns: { "conversation_id": string; "last_seen_at": string }[]
                           },
"mark_conversation_read":
{ Args: { "p_conversation_id": string }; Returns: undefined
                           },
"mark_opportunity_duplicate":
{ Args: { "p_duplicate_of": string,"p_opportunity_id": string }; Returns: undefined
                           },
"moderate_opportunity":
{ Args: { "p_action": Database["public"]['Enums']["moderation_action_type"],"p_opportunity_id": string,"p_reason"?: string }; Returns: undefined
                           },
"my_company_ids":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"need_member_candidates":
{ Args: { "p_limit"?: number,"p_opportunity_id": string }; Returns: {
              "company_id": string,"members": number,"name": string,"reasons": (string)[],"score": number
            }[]
                           },
"notify_company":
{ Args: { "p_body": string,"p_company_id": string,"p_exclude_user"?: string,"p_link": string,"p_send_email"?: boolean,"p_title": string,"p_type": string }; Returns: undefined
                           },
"notify_staff":
{ Args: { "p_body": string,"p_link": string,"p_title": string,"p_type": string }; Returns: undefined
                           },
"notify_user":
{ Args: { "p_body": string,"p_link": string,"p_send_email"?: boolean,"p_title": string,"p_type": string,"p_user_id": string }; Returns: undefined
                           },
"open_opportunity_counts":
{ Args: Record<PropertyKey, never>; Returns: {
              "dimension": string,"key": string,"n": number
            }[]
                           },
"opportunity_matches_alert":
{ Args: { "p_alert_id": string,"p_opportunity_id": string }; Returns: boolean
                           },
"opportunity_owner_transition_allowed":
{ Args: { "p_from": Database["public"]['Enums']["opportunity_status"],"p_to": Database["public"]['Enums']["opportunity_status"] }; Returns: boolean
                           },
"outreach_campaign_stats":
{ Args: { "p_campaign_id": string }; Returns: Json
                           },
"pipeline_rank":
{ Args: { "p_stage": Database["public"]['Enums']["pipeline_stage"] }; Returns: number
                           },
"plan_feature":
{ Args: { "p_key": string,"p_plan": string }; Returns: Json
                           },
"prepare_account_deletion":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"admin_seo_funnel":
{ Args: { "p_days"?: number }; Returns: {
              "origin": string,"page_type": string,"visits": number,"signups": number
            }[]
                           },
"winner_awards":
{ Args: { "p_key": string,"p_limit"?: number }; Returns: {
              "buyer_key": string | null,"buyer_name": string | null,"department_code": string | null,"idweb": string,"market_type": string | null,"published_on": string,"region": string | null,"sector_slug": string | null,"title": string,"url": string | null,"winner_keys": string[],"winners": string[]
            }[]
                           },
"top_winners":
{ Args: { "p_sector"?: string,"p_region"?: string,"p_since"?: string,"p_limit"?: number }; Returns: {
              "winner_key": string,"winner_name": string,"awards": number,"last_on": string
            }[]
                           },
"award_counts":
{ Args: Record<PropertyKey, never>; Returns: {
              "sector_slug": string | null,"region": string | null,"n": number
            }[]
                           },
"public_buyers":
{ Args: { "p_limit"?: number,"p_offset"?: number }; Returns: {
              "last_published_at": string,"name": string,"open_count": number,"region": string,"slug": string,"total_count": number
            }[]
                           },
"public_platform_stats":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"public_testimonials":
{ Args: { "p_limit"?: number }; Returns: {
              "id": string,"author_name": string,"author_role": string | null,"company_name": string | null,"company_slug": string | null,"logo_path": string | null,"quote": string,"rating": number | null,"created_at": string
            }[]
                           },
"alert_open_matches":
{ Args: { "p_alert_id": string }; Returns: number
                           },
"public_need_proof":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"public_rating":
{ Args: Record<PropertyKey, never>; Returns: { "average": number | null,"count": number }[]
                           },
"process_pioneer_rewards":
{ Args: { "p_limit"?: number }; Returns: Json
                           },
"extend_underdelivered_boosts":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"campaign_companies":
{ Args: { "p_sector"?: string | null; "p_limit"?: number }; Returns: { "id": string,"name": string,"slug": string,"city": string | null,"logo_path": string | null,"tagline": string | null,"ad_title": string | null }[]
                           },
"request_visibility_boost":
{ Args: { "p_company_id": string; "p_target": string; "p_opportunity_id": string | null; "p_daily": number; "p_featured_days": number; "p_duration_days": number; "p_price_ht": number; "p_targeting"?: Json }; Returns: string
                           },
"cancel_visibility_boost":
{ Args: { "p_id": string }; Returns: undefined
                           },
"stop_visibility_boost":
{ Args: { "p_id": string; "p_note"?: string | null }; Returns: undefined
                           },
"review_visibility_boost":
{ Args: { "p_id": string; "p_approve": boolean; "p_note"?: string | null }; Returns: undefined
                           },
"boost_audience":
{ Args: { "p_company_id": string; "p_targeting"?: Json }; Returns: Json
                           },
"boost_audience_count":
{ Args: { "p_company_id": string; "p_targeting"?: Json }; Returns: number
                           },
"boost_target_sample":
{ Args: { "p_company_id": string; "p_targeting"?: Json; "p_limit"?: number }; Returns: { "name": string; "city": string | null; "activity": string | null; "region": string | null }[]
                           },
"alert_leads_stats":
{ Args: never; Returns: { "total": number,"confirmed": number,"pending": number,"unsubscribed": number,"converted": number,"nudges": number }[] },
"alert_leads_due_nudge":
{ Args: { "p_limit"?: number }; Returns: { "id": string,"email": string,"token": string,"nudges_sent": number,"sector_slug": string | null,"department_code": string | null,"region": string | null,"buyer_slug": string | null,"buyer_name": string | null }[] },
"own_pick_prospects":
{ Args: { "p_limit": number; "p_per_offer"?: number }; Returns: { "prospect_id": string; "email": string; "opportunity_id": string; "trade": string }[]
                           },
"boost_pick_prospects":
{ Args: { "p_boost_id": string; "p_limit": number; "p_min_days"?: number; "p_widen"?: number }; Returns: { "id": string,"email": string }[]
                           },
"start_paid_boost":
{ Args: { "p_id": string; "p_paid": boolean }; Returns: boolean }
"campaign_results":
{ Args: never; Returns: { "company_id": string; "company": string; "slug": string; "since": string; "presented": number; "visits": number; "useful": number; "handled": number; "refused": number }[] },
"award_winners_to_resolve":
{ Args: { "p_limit": number }; Returns: { "winner_key": string; "name": string; "department_code": string | null; "wins": number }[]
                           },
"prospect_counts_by_naf_dept": {
        Args: { p_keys: string[] }
        Returns: { k: string; n: number }[]
      }
      "boost_enrich_targets":
{ Args: { "p_limit": number }; Returns: { "id": string }[]
                           },
"process_prospection_announce":
{ Args: { "p_limit"?: number }; Returns: Json
                           }
            "process_visibility_announce":
{ Args: { "p_limit"?: number }; Returns: Json
                           },
"public_prospect_reach":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"process_visibility_nudges":
{ Args: { "p_limit"?: number }; Returns: number
                           },
"process_visibility_boosts":
{ Args: { "p_limit"?: number }; Returns: Json
                           },
"public_featured":
{ Args: { "p_kind"?: string; "p_limit"?: number }; Returns: { "id": string,"name": string,"slug": string,"logo_path": string | null,"city": string | null,"title": string | null,"opportunity_id": string | null }[]
                           },
"process_testimonial_requests":
{ Args: { "p_limit"?: number }; Returns: number
                           },
"public_activity":
{ Args: { "p_limit"?: number }; Returns: Json
                           },
"public_member_companies":
{ Args: { "p_limit"?: number }; Returns: {
              "city": string | null,"logo_path": string | null,"name": string,"region": string | null,"size": Database["public"]["Enums"]["company_size"] | null,"slug": string
            }[]
                           },
"purge_campaign_placeholders":
{ Args: { "p_limit"?: number }; Returns: number
                           },
"process_pipeline_reminders":
{ Args: { "p_limit"?: number }; Returns: number
                           },
"process_deadline_reminders":
{ Args: { "p_limit"?: number }; Returns: number
                           },
"auto_moderate_opportunity":
{ Args: { "p_opportunity_id": string,"p_action": Database["public"]['Enums']["moderation_action_type"],"p_reason"?: string }; Returns: boolean
                           },
"auto_verify_company":
{ Args: { "p_company_id": string,"p_note": string }; Returns: boolean
                           },
"freelance_offers":
{ Args: { "p_terms": string[],"p_limit"?: number,"p_offset"?: number,"p_include_demo"?: boolean,"p_all_missions"?: boolean }; Returns: {
              "id": string,"title": string,"summary": string | null,"type": Database["public"]['Enums']["opportunity_type"],"origin": Database["public"]['Enums']["opportunity_origin"],"sector_slug": string | null,"city": string | null,"department_code": string | null,"region": string | null,"response_deadline": string | null,"published_at": string | null,"buyer": string | null,"is_mission": boolean,"total_count": number
            }[]
                           },
"count_search":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"start_pro_trial":
{ Args: { "p_company_id": string }; Returns: string
                           },
"launch_paid_offer":
{ Args: { "p_ends_at": string,"p_seats"?: number }; Returns: Json
                           },
"widen_sparse_alerts":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"convert_need_to_service_offer":
{ Args: { "p_opportunity_id": string,"p_note"?: string }; Returns: string
                           },
"public_week_companies":
{ Args: { "p_limit"?: number }; Returns: Json
                           },
"add_application_follower":
{ Args: { "p_company_id": string,"p_opportunity_id": string,"p_user_id": string }; Returns: boolean
                           },
"remove_application_follower":
{ Args: { "p_company_id": string,"p_opportunity_id": string,"p_user_id": string }; Returns: undefined
                           },
"contact_company":
{ Args: { "p_target_company_id": string,"p_company_id": string,"p_body": string }; Returns: string
                           },
"contact_service_offer":
{ Args: { "p_offer_id": string,"p_company_id": string,"p_body": string }; Returns: string
                           },
"briefs_to_rewrite":
{ Args: { "p_style": number,"p_limit"?: number }; Returns: {
              "opportunity_id": string
            }[]
                           },
"touch_visit":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"return_rates":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"process_need_reminders":
{ Args: { "p_limit"?: number }; Returns: Json
                           },
"purge_page_views":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"raise_plan_limit":
{ Args: { "p_key": string,"p_message": string }; Returns: undefined
                           },
"recommended_opportunities":
{ Args: { "p_company_id": string,"p_include_demo"?: boolean,"p_limit"?: number }; Returns: {
              "city": string,"id": string,"is_demo": boolean,"origin": Database["public"]['Enums']["opportunity_origin"],"published_at": string,"reasons": (string)[],"response_deadline": string,"score": number,"sector_slug": string,"title": string,"type": Database["public"]['Enums']["opportunity_type"]
            }[]
                           },
"register_proposal_document":
{ Args: { "p_file_name": string,"p_mime_type": string,"p_proposal_id": string,"p_size_bytes": number,"p_storage_path": string }; Returns: string
                           },
"remove_company_member":
{ Args: { "p_member_id": string }; Returns: undefined
                           },
"require_active_user":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"require_admin":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"require_staff":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"reserved_company_slugs":
{ Args: Record<PropertyKey, never>; Returns: (string)[]
                           },
"resolve_place":
{ Args: { "p_city": string,"p_postal_code": string }; Returns: {
              "department_code": string,
"department_name": string,
"id": number,
"insee_code": string | null,
"lat": number,
"lng": number,
"name": string,
"population": number | null,
"postal_code": string,
"region": string,
"slug": string
            }
                          SetofOptions: {
        from: "*"
        to: "places"
        isOneToOne: true
        isSetofReturn: false
      } },
"resolve_report":
{ Args: { "p_note": string,"p_report_id": string,"p_status": Database["public"]['Enums']["report_status"] }; Returns: undefined
                           },
"save_proposal_evaluation":
{ Args: { "p_note": string,"p_proposal_id": string,"p_score": number }; Returns: undefined
                           },
"directory_family_counts":
{ Args: { "p_families": Json,"p_include_demo"?: boolean }; Returns: {
              "companies": number,"family": string
            }[]
                           },
"search_companies":
{ Args: { "p_department"?: string,"p_include_demo"?: boolean,"p_kind"?: Database["public"]['Enums']["company_kind"],"p_limit"?: number,"p_offset"?: number,"p_q"?: string,"p_sector"?: string,"p_size"?: Database["public"]['Enums']["company_size"],"p_sectors"?: (string)[],"p_skills"?: (string)[],"p_city"?: string,"p_with_photos"?: boolean,"p_certified"?: boolean,"p_available"?: boolean }; Returns: {
              "city": string,"department_code": string,"id": string,"is_demo": boolean,"kind": Database["public"]['Enums']["company_kind"],"logo_path": string,"name": string,"sectors": (string)[],"size": Database["public"]['Enums']["company_size"],"skills": (string)[],"slug": string,"tagline": string,"total_count": number,"verified": boolean,"photo_path": string | null,"photos_count": number,"certifications": (string)[] | null,"founded_year": number | null,"available": boolean
            }[]
                           },
"search_opportunities":
{ Args: { "p_city"?: string,"p_company_size"?: Database["public"]['Enums']["company_size"],"p_deadline_before"?: string,"p_department"?: string,"p_include_demo"?: boolean,"p_limit"?: number,"p_offset"?: number,"p_origin"?: Database["public"]['Enums']["opportunity_origin"],"p_place"?: string,"p_published_since"?: string,"p_q"?: string,"p_radius_km"?: number,"p_region"?: string,"p_sector"?: string,"p_skills"?: (string)[],"p_sort"?: string,"p_source"?: string,"p_status"?: string,"p_types"?: (Database["public"]['Enums']["opportunity_type"])[] }; Returns: {
              "budget_max": number,"budget_min": number,"budget_visible": boolean,"city": string,"company_id": string,"company_logo_path": string,"company_name": string,"company_slug": string,"company_verified": boolean,"department_code": string,"distance_km": number,"effective_status": string,"external_buyer_name": string,"id": string,"is_demo": boolean,"origin": Database["public"]['Enums']["opportunity_origin"],"published_at": string,"rank": number,"region": string,"response_deadline": string,"sector_slug": string,"skills": (string)[],"source_name": string,"status": Database["public"]['Enums']["opportunity_status"],"summary": string,"title": string,"total_count": number,"type": Database["public"]['Enums']["opportunity_type"],"visibility": Database["public"]['Enums']["opportunity_visibility"]
            }[]
                           },
"send_message":
{ Args: { "p_attachment_name"?: string,"p_attachment_path"?: string,"p_body": string,"p_conversation_id": string }; Returns: string
                           },
"seo_snapshot":
{ Args: { "p_now"?: string }; Returns: Json
                           },
"visit_origin":
{ Args: { "p_session": string }; Returns: string
                           },
"set_company_member_role":
{ Args: { "p_member_id": string,"p_role": Database["public"]['Enums']["company_role"] }; Returns: undefined
                           },
"slugify":
{ Args: { "p_text": string }; Returns: string
                           },
"staff_mfa_ok":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"start_conversation":
{ Args: { "p_body": string,"p_opportunity_id": string,"p_supplier_company_id": string }; Returns: string
                           },
"storage_parent_id":
{ Args: { "p_name": string }; Returns: string
                           },
"submit_proposal":
{ Args: { "p_additional_info"?: string,"p_company_id": string,"p_lead_time"?: string,"p_message": string,"p_opportunity_id": string,"p_price_amount"?: number,"p_price_details"?: string,"p_proposal_text"?: string,"p_valid_until"?: string }; Returns: string
                           },
"suivi_audience":
{ Args: Record<PropertyKey, never>; Returns: {
              "company_name": string,"company_region": string,"company_sectors": (string)[],"company_department": string | null,"company_department_name": string | null,"alert_departments": (string)[],"alert_sectors": (string)[],"alert_terms": (string)[],"created_at": string,"email": string,"frequency": string,"full_name": string,"has_alert": boolean,"has_company": boolean,"has_logo": boolean,"has_need": boolean,"keywords": (string)[],"last_seen_at": string,"profile_complete": boolean,"regions": (string)[],"sectors": (string)[],"types": (Database["public"]['Enums']["opportunity_type"])[],"user_id": string,"veille_on": boolean
            }[]
                           },
"track_event":
{ Args: { "p_event_name": string,"p_properties"?: Json }; Returns: undefined
                           },
"trusted":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"unaccent_simple":
{ Args: { "p": string }; Returns: string
                           },
"unique_company_slug":
{ Args: { "p_name": string }; Returns: string
                           },
"user_plan":
{ Args: { "p_user_id"?: string }; Returns: string
                           },
"veille_audience":
{ Args: Record<PropertyKey, never>; Returns: {
              "alert_departments": (string)[],"alert_sectors": (string)[],"alert_terms": (string)[],"company_department": string,"company_name": string,"company_region": string,"company_sectors": (string)[],"consent": string,"email": string,"frequency": string,"full_name": string,"keywords": (string)[],"regions": (string)[],"sectors": (string)[],"types": (Database["public"]['Enums']["opportunity_type"])[],"user_id": string
            }[]
                           },
"veille_invitation_candidates":
{ Args: Record<PropertyKey, never>; Returns: {
              "company_region": string,"company_sectors": (string)[],"email": string,"full_name": string,"user_id": string
            }[]
                           },
"withdraw_interest":
{ Args: { "p_interest_id": string }; Returns: undefined
                           },
"withdraw_proposal":
{ Args: { "p_proposal_id": string }; Returns: undefined
                           }
          }
          Enums: {
            "account_status": "ACTIVE"|"SUSPENDED"|"DELETED","alert_frequency": "IMMEDIATE"|"DAILY"|"WEEKLY","company_kind": "SUPPLIER"|"BUYER"|"BOTH","company_role": "COMPANY_MEMBER"|"COMPANY_ADMIN","company_size": "INDEPENDANT"|"TPE"|"PME"|"ETI"|"GE","company_status": "PENDING"|"ACTIVE"|"SUSPENDED","email_status": "PENDING"|"SENT"|"FAILED"|"SKIPPED","interest_status": "PENDING"|"SHORTLISTED"|"INFO_REQUESTED"|"ACCEPTED"|"DECLINED"|"WITHDRAWN","moderation_action_type": "APPROVE"|"REJECT"|"REQUEST_CHANGES"|"SUSPEND"|"ARCHIVE"|"REINSTATE","opportunity_origin": "INTERNAL"|"EXTERNAL","opportunity_outcome": "AWARDED"|"NOT_AWARDED"|"CANCELLED"|"UNKNOWN","opportunity_status": "DRAFT"|"PENDING_REVIEW"|"CHANGES_REQUESTED"|"REJECTED"|"PUBLISHED"|"PAUSED"|"CLOSED"|"EXPIRED"|"SUSPENDED"|"ARCHIVED","opportunity_type": "NEED"|"MISSION"|"QUOTE_REQUEST"|"PRIVATE_CONSULTATION"|"PRIVATE_TENDER"|"EXTERNAL_OPPORTUNITY"|"PUBLIC_TENDER","opportunity_visibility": "PUBLIC"|"MEMBERS_ONLY","pipeline_stage": "DETECTED"|"QUALIFIED"|"INTERESTED"|"RESPONSE_PREPARING"|"RESPONSE_SENT"|"DISCUSSION"|"NEGOTIATION"|"WON"|"LOST","platform_role": "USER"|"MODERATOR"|"ADMIN"|"SUPER_ADMIN","proposal_status": "SUBMITTED"|"SHORTLISTED"|"INFO_REQUESTED"|"SELECTED"|"DECLINED"|"WITHDRAWN","report_status": "OPEN"|"REVIEWING"|"RESOLVED"|"DISMISSED","report_target": "OPPORTUNITY"|"COMPANY"|"MESSAGE"|"USER"|"PROPOSAL","source_status": "DRAFT"|"LEGAL_REVIEW"|"APPROVED"|"SUSPENDED"|"REJECTED"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "account_status": ["ACTIVE", "SUSPENDED", "DELETED"],"alert_frequency": ["IMMEDIATE", "DAILY", "WEEKLY"],"company_kind": ["SUPPLIER", "BUYER", "BOTH"],"company_role": ["COMPANY_MEMBER", "COMPANY_ADMIN"],"company_size": ["INDEPENDANT", "TPE", "PME", "ETI", "GE"],"company_status": ["PENDING", "ACTIVE", "SUSPENDED"],"email_status": ["PENDING", "SENT", "FAILED", "SKIPPED"],"interest_status": ["PENDING", "SHORTLISTED", "INFO_REQUESTED", "ACCEPTED", "DECLINED", "WITHDRAWN"],"moderation_action_type": ["APPROVE", "REJECT", "REQUEST_CHANGES", "SUSPEND", "ARCHIVE", "REINSTATE"],"opportunity_origin": ["INTERNAL", "EXTERNAL"],"opportunity_outcome": ["AWARDED", "NOT_AWARDED", "CANCELLED", "UNKNOWN"],"opportunity_status": ["DRAFT", "PENDING_REVIEW", "CHANGES_REQUESTED", "REJECTED", "PUBLISHED", "PAUSED", "CLOSED", "EXPIRED", "SUSPENDED", "ARCHIVED"],"opportunity_type": ["NEED", "MISSION", "QUOTE_REQUEST", "PRIVATE_CONSULTATION", "PRIVATE_TENDER", "EXTERNAL_OPPORTUNITY", "PUBLIC_TENDER"],"opportunity_visibility": ["PUBLIC", "MEMBERS_ONLY"],"pipeline_stage": ["DETECTED", "QUALIFIED", "INTERESTED", "RESPONSE_PREPARING", "RESPONSE_SENT", "DISCUSSION", "NEGOTIATION", "WON", "LOST"],"platform_role": ["USER", "MODERATOR", "ADMIN", "SUPER_ADMIN"],"proposal_status": ["SUBMITTED", "SHORTLISTED", "INFO_REQUESTED", "SELECTED", "DECLINED", "WITHDRAWN"],"report_status": ["OPEN", "REVIEWING", "RESOLVED", "DISMISSED"],"report_target": ["OPPORTUNITY", "COMPANY", "MESSAGE", "USER", "PROPOSAL"],"source_status": ["DRAFT", "LEGAL_REVIEW", "APPROVED", "SUSPENDED", "REJECTED"]
          }
        }
} as const
