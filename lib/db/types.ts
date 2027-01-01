export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      ai_usage: {
        Row: {
          cost_cents: number
          created_at: string
          household_id: string
          id: string
          input_tokens: number
          kind: string
          model: string
          output_tokens: number
        }
        Insert: {
          cost_cents?: number
          created_at?: string
          household_id: string
          id?: string
          input_tokens?: number
          kind: string
          model: string
          output_tokens?: number
        }
        Update: {
          cost_cents?: number
          created_at?: string
          household_id?: string
          id?: string
          input_tokens?: number
          kind?: string
          model?: string
          output_tokens?: number
        }
        Relationships: [
          {
            foreignKeyName: "ai_usage_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      always_have: {
        Row: {
          canonical: string
          created_at: string
          household_id: string
          id: string
        }
        Insert: {
          canonical: string
          created_at?: string
          household_id: string
          id?: string
        }
        Update: {
          canonical?: string
          created_at?: string
          household_id?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "always_have_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      basics: {
        Row: {
          created_at: string
          days: string[]
          household_id: string
          id: string
          person_id: string | null
          picks: Json
          slot: string
        }
        Insert: {
          created_at?: string
          days?: string[]
          household_id: string
          id?: string
          person_id?: string | null
          picks?: Json
          slot: string
        }
        Update: {
          created_at?: string
          days?: string[]
          household_id?: string
          id?: string
          person_id?: string | null
          picks?: Json
          slot?: string
        }
        Relationships: [
          {
            foreignKeyName: "basics_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "basics_person_id_household_id_fkey"
            columns: ["person_id", "household_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      basket_misses: {
        Row: {
          food: string
          location_id: string
          missed_on: string
        }
        Insert: {
          food: string
          location_id: string
          missed_on: string
        }
        Update: {
          food?: string
          location_id?: string
          missed_on?: string
        }
        Relationships: []
      }
      cart_sends: {
        Row: {
          created_at: string
          household_id: string
          id: string
          items: Json
          modality: string
          profile_id: string | null
          status: string
          total_cents: number
          user_id: string
          week_id: string
        }
        Insert: {
          created_at?: string
          household_id: string
          id?: string
          items?: Json
          modality: string
          profile_id?: string | null
          status?: string
          total_cents?: number
          user_id?: string
          week_id: string
        }
        Update: {
          created_at?: string
          household_id?: string
          id?: string
          items?: Json
          modality?: string
          profile_id?: string | null
          status?: string
          total_cents?: number
          user_id?: string
          week_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cart_sends_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cart_sends_week_id_household_id_fkey"
            columns: ["week_id", "household_id"]
            isOneToOne: false
            referencedRelation: "weeks"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      cron_tokens: {
        Row: {
          claimed_at: string | null
          expires_at: string
          job: string
          token_hash: string
        }
        Insert: {
          claimed_at?: string | null
          expires_at: string
          job: string
          token_hash: string
        }
        Update: {
          claimed_at?: string | null
          expires_at?: string
          job?: string
          token_hash?: string
        }
        Relationships: []
      }
      households: {
        Row: {
          ai_cap_cents: number
          budget_cents: number
          busy_days: string[]
          category_store: Json
          created_at: string
          cushion_cents: number
          dinner_time: string
          fulfillment: string
          id: string
          kroger_location_id: string | null
          kroger_location_name: string | null
          name: string
          prefer_organic: boolean
          recipe_source: string
          slots: string[]
          time_zone: string
          trusted: boolean
          week_start: string
        }
        Insert: {
          ai_cap_cents?: number
          budget_cents?: number
          busy_days?: string[]
          category_store?: Json
          created_at?: string
          cushion_cents?: number
          dinner_time?: string
          fulfillment?: string
          id?: string
          kroger_location_id?: string | null
          kroger_location_name?: string | null
          name: string
          prefer_organic?: boolean
          recipe_source?: string
          slots?: string[]
          time_zone?: string
          trusted?: boolean
          week_start?: string
        }
        Update: {
          ai_cap_cents?: number
          budget_cents?: number
          busy_days?: string[]
          category_store?: Json
          created_at?: string
          cushion_cents?: number
          dinner_time?: string
          fulfillment?: string
          id?: string
          kroger_location_id?: string | null
          kroger_location_name?: string | null
          name?: string
          prefer_organic?: boolean
          recipe_source?: string
          slots?: string[]
          time_zone?: string
          trusted?: boolean
          week_start?: string
        }
        Relationships: []
      }
      invites: {
        Row: {
          created_at: string
          created_by: string
          expires_at: string
          household_id: string
          id: string
          token: string
          used_by: string | null
        }
        Insert: {
          created_at?: string
          created_by: string
          expires_at: string
          household_id: string
          id?: string
          token: string
          used_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string
          expires_at?: string
          household_id?: string
          id?: string
          token?: string
          used_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invites_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      item_product_choice: {
        Row: {
          canonical: string
          created_at: string
          household_id: string
          id: string
          search_term: string | null
          upc: string | null
          updated_at: string
        }
        Insert: {
          canonical: string
          created_at?: string
          household_id: string
          id?: string
          search_term?: string | null
          upc?: string | null
          updated_at?: string
        }
        Update: {
          canonical?: string
          created_at?: string
          household_id?: string
          id?: string
          search_term?: string | null
          upc?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "item_product_choice_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      item_store: {
        Row: {
          canonical: string
          created_at: string
          household_id: string
          id: string
          store: string
        }
        Insert: {
          canonical: string
          created_at?: string
          household_id: string
          id?: string
          store: string
        }
        Update: {
          canonical?: string
          created_at?: string
          household_id?: string
          id?: string
          store?: string
        }
        Relationships: [
          {
            foreignKeyName: "item_store_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      kroger_calls: {
        Row: {
          calls: number
          day: string
          household_id: string
        }
        Insert: {
          calls?: number
          day: string
          household_id: string
        }
        Update: {
          calls?: number
          day?: string
          household_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "kroger_calls_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      kroger_global_calls: {
        Row: {
          calls: number
          day: string
          untrusted_calls: number
        }
        Insert: {
          calls?: number
          day: string
          untrusted_calls?: number
        }
        Update: {
          calls?: number
          day?: string
          untrusted_calls?: number
        }
        Relationships: []
      }
      kroger_links: {
        Row: {
          profile_id: string | null
          sealed: string
          updated_at: string
          user_id: string
        }
        Insert: {
          profile_id?: string | null
          sealed: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          profile_id?: string | null
          sealed?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      kroger_matches: {
        Row: {
          candidates: Json
          canonical: string
          created_at: string
          fetched_at: string
          household_id: string
          id: string
          location_id: string
          organic_fallback: boolean
          term: string
        }
        Insert: {
          candidates?: Json
          canonical: string
          created_at?: string
          fetched_at?: string
          household_id: string
          id?: string
          location_id: string
          organic_fallback?: boolean
          term: string
        }
        Update: {
          candidates?: Json
          canonical?: string
          created_at?: string
          fetched_at?: string
          household_id?: string
          id?: string
          location_id?: string
          organic_fallback?: boolean
          term?: string
        }
        Relationships: [
          {
            foreignKeyName: "kroger_matches_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      meals: {
        Row: {
          base_servings: number
          card_note: string | null
          card_paths: string[]
          created_at: string
          everyone_vegetarian: boolean
          facts_checked_at: string | null
          household_id: string
          id: string
          ingredients: Json
          is_favorite: boolean
          is_regular: boolean
          is_side: boolean
          likes: number | null
          make_ahead: boolean
          method: string | null
          name: string
          person_changes: Json
          photo_credit: string | null
          photo_credit_url: string | null
          photo_path: string | null
          photo_preview: string | null
          photo_url: string | null
          photo_width: number | null
          prep: Json | null
          prep_by_hand: boolean
          rating: number | null
          rating_count: number | null
          recipe_from: string | null
          side_key: string | null
          source_url: string | null
          steps: Json | null
          times_planned: number
          total_minutes: number | null
          veg_swap: Json | null
        }
        Insert: {
          base_servings?: number
          card_note?: string | null
          card_paths?: string[]
          created_at?: string
          everyone_vegetarian?: boolean
          facts_checked_at?: string | null
          household_id: string
          id?: string
          ingredients?: Json
          is_favorite?: boolean
          is_regular?: boolean
          is_side?: boolean
          likes?: number | null
          make_ahead?: boolean
          method?: string | null
          name: string
          person_changes?: Json
          photo_credit?: string | null
          photo_credit_url?: string | null
          photo_path?: string | null
          photo_preview?: string | null
          photo_url?: string | null
          photo_width?: number | null
          prep?: Json | null
          prep_by_hand?: boolean
          rating?: number | null
          rating_count?: number | null
          recipe_from?: string | null
          side_key?: string | null
          source_url?: string | null
          steps?: Json | null
          times_planned?: number
          total_minutes?: number | null
          veg_swap?: Json | null
        }
        Update: {
          base_servings?: number
          card_note?: string | null
          card_paths?: string[]
          created_at?: string
          everyone_vegetarian?: boolean
          facts_checked_at?: string | null
          household_id?: string
          id?: string
          ingredients?: Json
          is_favorite?: boolean
          is_regular?: boolean
          is_side?: boolean
          likes?: number | null
          make_ahead?: boolean
          method?: string | null
          name?: string
          person_changes?: Json
          photo_credit?: string | null
          photo_credit_url?: string | null
          photo_path?: string | null
          photo_preview?: string | null
          photo_url?: string | null
          photo_width?: number | null
          prep?: Json | null
          prep_by_hand?: boolean
          rating?: number | null
          rating_count?: number | null
          recipe_from?: string | null
          side_key?: string | null
          source_url?: string | null
          steps?: Json | null
          times_planned?: number
          total_minutes?: number | null
          veg_swap?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "meals_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      meal_verdicts: {
        Row: {
          created_at: string
          eaten_on: string
          household_id: string
          id: string
          meal_id: string
          status: string
          updated_at: string
          updated_by: string | null
          votes: Json
        }
        Insert: {
          created_at?: string
          eaten_on: string
          household_id: string
          id?: string
          meal_id: string
          status: string
          updated_at?: string
          updated_by?: string | null
          votes?: Json
        }
        Update: {
          created_at?: string
          eaten_on?: string
          household_id?: string
          id?: string
          meal_id?: string
          status?: string
          updated_at?: string
          updated_by?: string | null
          votes?: Json
        }
        Relationships: [
          {
            foreignKeyName: "meal_verdicts_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meal_verdicts_meal_id_household_id_fkey"
            columns: ["meal_id", "household_id"]
            isOneToOne: false
            referencedRelation: "meals"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      members: {
        Row: {
          created_at: string
          household_id: string
          id: string
          role: string
          user_id: string
        }
        Insert: {
          created_at?: string
          household_id: string
          id?: string
          role: string
          user_id: string
        }
        Update: {
          created_at?: string
          household_id?: string
          id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "members_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      people: {
        Row: {
          age: number | null
          allergies: string[]
          appetite: number
          created_at: string
          diet: string
          dislikes: string[]
          household_id: string
          id: string
          name: string
          sort: number
          updated_at: string
        }
        Insert: {
          age?: number | null
          allergies?: string[]
          appetite?: number
          created_at?: string
          diet?: string
          dislikes?: string[]
          household_id: string
          id?: string
          name: string
          sort?: number
          updated_at?: string
        }
        Update: {
          age?: number | null
          allergies?: string[]
          appetite?: number
          created_at?: string
          diet?: string
          dislikes?: string[]
          household_id?: string
          id?: string
          name?: string
          sort?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "people_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      price_estimates: {
        Row: {
          canonical: string
          cents_per_base: number
          created_at: string
          household_id: string
          id: string
          kind: string
          on_sale: boolean
          product_image_url: string | null
          product_name: string | null
          source: string
          store: string
          updated_at: string
        }
        Insert: {
          canonical: string
          cents_per_base: number
          created_at?: string
          household_id: string
          id?: string
          kind: string
          on_sale?: boolean
          product_image_url?: string | null
          product_name?: string | null
          source?: string
          store: string
          updated_at?: string
        }
        Update: {
          canonical?: string
          cents_per_base?: number
          created_at?: string
          household_id?: string
          id?: string
          kind?: string
          on_sale?: boolean
          product_image_url?: string | null
          product_name?: string | null
          source?: string
          store?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_estimates_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      price_observations: {
        Row: {
          created_at: string
          household_id: string
          id: string
          location_id: string
          promo_cents: number | null
          regular_cents: number
          seen_on: string
          upc: string
        }
        Insert: {
          created_at?: string
          household_id: string
          id?: string
          location_id: string
          promo_cents?: number | null
          regular_cents: number
          seen_on?: string
          upc: string
        }
        Update: {
          created_at?: string
          household_id?: string
          id?: string
          location_id?: string
          promo_cents?: number | null
          regular_cents?: number
          seen_on?: string
          upc?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_observations_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          device: string
          endpoint: string
          id: string
          last_ok_at: string | null
          p256dh: string
          user_id: string
        }
        Insert: {
          auth: string
          created_at?: string
          device?: string
          endpoint: string
          id?: string
          last_ok_at?: string | null
          p256dh: string
          user_id?: string
        }
        Update: {
          auth?: string
          created_at?: string
          device?: string
          endpoint?: string
          id?: string
          last_ok_at?: string | null
          p256dh?: string
          user_id?: string
        }
        Relationships: []
      }
      reminder_prefs: {
        Row: {
          evening_on: boolean
          evening_time: string
          quiet_end: string
          quiet_start: string
          timed_on: boolean
          updated_at: string
          user_id: string
        }
        Insert: {
          evening_on?: boolean
          evening_time?: string
          quiet_end?: string
          quiet_start?: string
          timed_on?: boolean
          updated_at?: string
          user_id?: string
        }
        Update: {
          evening_on?: boolean
          evening_time?: string
          quiet_end?: string
          quiet_start?: string
          timed_on?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      reminder_sends: {
        Row: {
          key: string
          sent_at: string
          user_id: string
        }
        Insert: {
          key: string
          sent_at?: string
          user_id: string
        }
        Update: {
          key?: string
          sent_at?: string
          user_id?: string
        }
        Relationships: []
      }
      spend_limits: {
        Row: {
          only_row: boolean
          per_day: number
          per_minute: number
          untrusted_day_cents: number
          untrusted_kroger_day: number
        }
        Insert: {
          only_row?: boolean
          per_day?: number
          per_minute?: number
          untrusted_day_cents?: number
          untrusted_kroger_day?: number
        }
        Update: {
          only_row?: boolean
          per_day?: number
          per_minute?: number
          untrusted_day_cents?: number
          untrusted_kroger_day?: number
        }
        Relationships: []
      }
      staples: {
        Row: {
          active: boolean
          amount: number
          canonical: string
          created_at: string
          household_id: string
          id: string
          role: string
          unit: string
        }
        Insert: {
          active?: boolean
          amount: number
          canonical: string
          created_at?: string
          household_id: string
          id?: string
          role: string
          unit: string
        }
        Update: {
          active?: boolean
          amount?: number
          canonical?: string
          created_at?: string
          household_id?: string
          id?: string
          role?: string
          unit?: string
        }
        Relationships: [
          {
            foreignKeyName: "staples_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      store_basket_prices: {
        Row: {
          created_at: string
          food: string
          location_id: string
          name: string
          promo_cents: number | null
          regular_cents: number
          seen_on: string
          size: Json | null
          size_text: string
          sold_by: string
          upc: string
        }
        Insert: {
          created_at?: string
          food: string
          location_id: string
          name: string
          promo_cents?: number | null
          regular_cents: number
          seen_on: string
          size?: Json | null
          size_text?: string
          sold_by: string
          upc: string
        }
        Update: {
          created_at?: string
          food?: string
          location_id?: string
          name?: string
          promo_cents?: number | null
          regular_cents?: number
          seen_on?: string
          size?: Json | null
          size_text?: string
          sold_by?: string
          upc?: string
        }
        Relationships: []
      }
      week_added: {
        Row: {
          added_by: string | null
          amount: number
          created_at: string
          canonical: string
          household_id: string
          id: string
          role: string
          unit: string
          week_id: string
        }
        Insert: {
          added_by?: string | null
          amount?: number
          created_at?: string
          canonical: string
          household_id: string
          id?: string
          role?: string
          unit?: string
          week_id: string
        }
        Update: {
          added_by?: string | null
          amount?: number
          created_at?: string
          canonical?: string
          household_id?: string
          id?: string
          role?: string
          unit?: string
          week_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "week_added_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "week_added_week_id_household_id_fkey"
            columns: ["week_id", "household_id"]
            isOneToOne: false
            referencedRelation: "weeks"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      week_item_state: {
        Row: {
          checked: boolean
          created_at: string
          have_it: boolean
          household_id: string
          id: string
          item_key: string
          outside_budget: boolean
          pack_count: number | null
          updated_by: string | null
          week_id: string
        }
        Insert: {
          checked?: boolean
          created_at?: string
          have_it?: boolean
          household_id: string
          id?: string
          item_key: string
          outside_budget?: boolean
          pack_count?: number | null
          updated_by?: string | null
          week_id: string
        }
        Update: {
          checked?: boolean
          created_at?: string
          have_it?: boolean
          household_id?: string
          id?: string
          item_key?: string
          outside_budget?: boolean
          pack_count?: number | null
          updated_by?: string | null
          week_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "week_item_state_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "week_item_state_week_id_household_id_fkey"
            columns: ["week_id", "household_id"]
            isOneToOne: false
            referencedRelation: "weeks"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      week_meals: {
        Row: {
          created_at: string
          day: string
          household_id: string
          id: string
          leftover_of: string | null
          meal_id: string
          picked_by: string | null
          prep_done: string[]
          servings_override: number | null
          slot: string
          updated_by: string | null
          week_id: string
        }
        Insert: {
          created_at?: string
          day: string
          household_id: string
          id?: string
          leftover_of?: string | null
          meal_id: string
          picked_by?: string | null
          prep_done?: string[]
          servings_override?: number | null
          slot: string
          updated_by?: string | null
          week_id: string
        }
        Update: {
          created_at?: string
          day?: string
          household_id?: string
          id?: string
          leftover_of?: string | null
          meal_id?: string
          picked_by?: string | null
          prep_done?: string[]
          servings_override?: number | null
          slot?: string
          updated_by?: string | null
          week_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "week_meals_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "week_meals_leftover_of_fkey"
            columns: ["leftover_of"]
            isOneToOne: true
            referencedRelation: "week_meals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "week_meals_meal_id_household_id_fkey"
            columns: ["meal_id", "household_id"]
            isOneToOne: false
            referencedRelation: "meals"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "week_meals_picked_by_household_id_fkey"
            columns: ["picked_by", "household_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "week_meals_week_id_household_id_fkey"
            columns: ["week_id", "household_id"]
            isOneToOne: false
            referencedRelation: "weeks"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      week_sides: {
        Row: {
          created_at: string
          household_id: string
          id: string
          meal_id: string
          week_meal_id: string
        }
        Insert: {
          created_at?: string
          household_id: string
          id?: string
          meal_id: string
          week_meal_id: string
        }
        Update: {
          created_at?: string
          household_id?: string
          id?: string
          meal_id?: string
          week_meal_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "week_sides_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "week_sides_meal_id_household_id_fkey"
            columns: ["meal_id", "household_id"]
            isOneToOne: false
            referencedRelation: "meals"
            referencedColumns: ["id", "household_id"]
          },
          {
            foreignKeyName: "week_sides_week_meal_id_household_id_fkey"
            columns: ["week_meal_id", "household_id"]
            isOneToOne: false
            referencedRelation: "week_meals"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      week_use_up: {
        Row: {
          added_by: string | null
          created_at: string
          food: string
          household_id: string
          id: string
          week_id: string
        }
        Insert: {
          added_by?: string | null
          created_at?: string
          food: string
          household_id: string
          id?: string
          week_id: string
        }
        Update: {
          added_by?: string | null
          created_at?: string
          food?: string
          household_id?: string
          id?: string
          week_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "week_use_up_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "week_use_up_week_id_household_id_fkey"
            columns: ["week_id", "household_id"]
            isOneToOne: false
            referencedRelation: "weeks"
            referencedColumns: ["id", "household_id"]
          },
        ]
      }
      weeks: {
        Row: {
          busy_days: string[]
          created_at: string
          days_off: string[]
          household_id: string
          id: string
          week_start: string
        }
        Insert: {
          busy_days?: string[]
          created_at?: string
          days_off?: string[]
          household_id: string
          id?: string
          week_start: string
        }
        Update: {
          busy_days?: string[]
          created_at?: string
          days_off?: string[]
          household_id?: string
          id?: string
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "weeks_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_invite: { Args: { p_token: string }; Returns: string }
      ad_week_start: { Args: { d: string }; Returns: string }
      ai_gate: { Args: { h: string; hold_cents: number }; Returns: string }
      ai_spend_since: { Args: { h: string; since: string }; Returns: number }
      basket_due: {
        Args: {
          foods: string[]
          max_rows: number
          only_loc?: string | null
          token: string
        }
        Returns: {
          food: string
          location_id: string
        }[]
      }
      basket_spend: { Args: { n: number; token: string }; Returns: boolean }
      basket_tick: { Args: never; Returns: undefined }
      basket_week: { Args: never; Returns: string }
      basket_write: {
        Args: { loc: string; missed: string[]; rows: Json; token: string }
        Returns: number
      }
      create_household: { Args: { p_name: string }; Returns: string }
      create_invite: { Args: never; Returns: string }
      cron_call: { Args: { job: string; path: string }; Returns: undefined }
      cron_ok: { Args: { job: string; token: string }; Returns: boolean }
      cron_run_ok: { Args: { job: string; token: string }; Returns: boolean }
      is_member: { Args: { h: string }; Returns: boolean }
      is_member_of_photo_folder: {
        Args: { object_name: string }
        Returns: boolean
      }
      is_owner: { Args: { h: string }; Returns: boolean }
      kroger_limited: { Args: never; Returns: boolean }
      kroger_spend: { Args: { h: string; n: number }; Returns: number }
      prep_ids_ok: { Args: { a: string[] }; Returns: boolean }
      prep_mark: {
        Args: { p_done: boolean; p_item: string; p_week_meal: string }
        Returns: string[]
      }
      push_test_allowed: { Args: never; Returns: boolean }
      reminders_claim: {
        Args: { p_keys: string[]; p_user: string; token: string }
        Returns: string[]
      }
      reminders_material: { Args: { token: string }; Returns: Json }
      reminders_report: {
        Args: { p_gone: string[]; p_ok: string[]; token: string }
        Returns: number
      }
      reminders_tick: { Args: never; Returns: undefined }
      store_sales: {
        Args: { h: string }
        Returns: {
          food: string
          history: number[]
          name: string
          promo_cents: number | null
          regular_cents: number
          seen_on: string
          size: Json | null
          size_text: string
          sold_by: string
          upc: string
        }[]
      }
      test_cron_token: { Args: { job?: string }; Returns: string }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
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
