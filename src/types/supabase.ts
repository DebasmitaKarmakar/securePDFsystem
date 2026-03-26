export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export interface Database {
  public: {
    Tables: {
      documents: {
        Row: {
          id: string
          user_id: string
          file_name: string
          storage_path: string
          file_size: number
          mime_type: string | null
          is_copy_disabled: boolean
          is_edit_disabled: boolean
          password_hash: string | null
          expiry_time: string | null
          status: string | null
          created_at: string
          updated_at: string | null
        }
        Insert: {
          id?: string
          user_id: string
          file_name: string
          storage_path: string
          file_size: number
          mime_type?: string | null
          is_copy_disabled?: boolean
          is_edit_disabled?: boolean
          password_hash?: string | null
          expiry_time?: string | null
          status?: string | null
          created_at?: string
          updated_at?: string | null
        }
        Update: {
          id?: string
          user_id?: string
          file_name?: string
          storage_path?: string
          file_size?: number
          mime_type?: string | null
          is_copy_disabled?: boolean
          is_edit_disabled?: boolean
          password_hash?: string | null
          expiry_time?: string | null
          status?: string | null
          created_at?: string
          updated_at?: string | null
        }
      }
      access_logs: {
        Row: {
          id: string
          user_id: string | null
          document_id: string
          action: string | null
          access_time: string
          ip_address: string | null
          device_info: string | null
        }
        Insert: {
          id?: string
          user_id?: string | null
          document_id: string
          action?: string | null
          access_time?: string
          ip_address?: string | null
          device_info?: string | null
        }
        Update: {
          id?: string
          user_id?: string | null
          document_id?: string
          action?: string | null
          access_time?: string
          ip_address?: string | null
          device_info?: string | null
        }
      }
      realtime_events: {
        Row: {
          id: string
          user_id: string | null
          event_type: string
          payload: Json | null
          created_at: string
        }
        Insert: {
          id?: string
          user_id?: string | null
          event_type: string
          payload?: Json | null
          created_at?: string
        }
        Update: {
          id?: string
          user_id?: string | null
          event_type?: string
          payload?: Json | null
          created_at?: string
        }
      }
    }
  }
}
