export type PaymentUnit = 'per_hour' | 'per_day' | 'per_job' | 'per_month';
export type CurrencyCode = 'INR';

export type WorkerListingStatus = 'Active' | 'Inactive';
export type AvailabilityMode = 'immediate' | 'scheduled' | 'flexible' | 'weekends';

export type WorkPostStatus =
  | 'Open'
  | 'Filled'
  | 'Closed'
  | 'Cancelled'
  | 'In Progress'
  | 'Completed';

export type ScheduleType = 'immediate' | 'scheduled' | 'flexible';

export type RequestStatus =
  | 'Pending'
  | 'Accepted'
  | 'Rejected'
  | 'Cancelled'
  | 'In Progress'
  | 'Completed — Awaiting Confirmation'
  | 'Confirmed'
  | 'Disputed';

export type NotificationType =
  | 'application_received'
  | 'hire_request_received'
  | 'request_accepted'
  | 'request_rejected'
  | 'assignment_cancelled'
  | 'work_started'
  | 'completion_submitted'
  | 'completion_confirmed'
  | 'work_disputed';

export interface PrivateProfile {
  id: string;
  phone: string;
  email: string;
  created_at: string;
  updated_at: string;
}

export interface PublicProfile {
  user_id: string;
  display_name: string;
  avatar_path: string | null;
  city: string;
  locality: string;
  public_bio: string;
  verified_completed_count: number;
  updated_at: string;
}

export interface WorkerListing {
  id: string;
  user_id: string;
  trade_category: string;
  normalized_trade?: string;
  occupation_title: string;
  skills: string[];
  experience_years: number;
  description: string;
  expected_amount_per_worker: number;
  currency_code: CurrencyCode;
  payment_unit: PaymentUnit;
  service_city: string;
  service_area: string;
  service_radius_km: number;
  availability_mode: AvailabilityMode;
  accepting_requests: boolean;
  available_from: string | null;
  cover_image_path: string | null;
  status: WorkerListingStatus;
  created_at: string;
  updated_at: string;
  public_profile?: PublicProfile | null;
}

export interface WorkPost {
  id: string;
  user_id: string;
  title: string;
  description: string;
  trade_category: string;
  normalized_trade?: string;
  required_skills: string[];
  location: string;
  city: string;
  area: string;
  payment_amount_per_worker: number;
  currency_code: CurrencyCode;
  payment_unit: PaymentUnit;
  duration: string;
  workers_required: number;
  filled_count: number;
  schedule_type: ScheduleType;
  start_at: string | null;
  end_at: string | null;
  cover_image_path: string | null;
  status: WorkPostStatus;
  created_at: string;
  updated_at: string;
  hirer_profile?: PublicProfile | null;
}

export interface WorkRequest {
  id: string;
  sender_id: string;
  receiver_id: string;
  work_post_id: string | null;
  worker_listing_id: string | null;
  message: string;
  requested_start_at: string | null;
  requested_end_at: string | null;
  status: RequestStatus;
  dispute_reason: string | null;
  created_at: string;
  updated_at: string;
  sender_profile?: PublicProfile | null;
  receiver_profile?: PublicProfile | null;
  work_post?: WorkPost | null;
  worker_listing?: WorkerListing | null;
}

export interface AppNotification {
  id: string;
  user_id: string;
  request_id: string | null;
  notification_type: NotificationType;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

export interface ContactDetails {
  participant_user_id: string;
  display_name: string;
  phone: string;
  email: string;
}

export const TRADE_CATEGORIES = [
  'Electrician',
  'Plumber',
  'Carpenter',
  'Painter',
  'Cleaner',
  'Construction Helper',
  'Mason',
  'AC & Appliance Technician',
  'Welder',
  'Gardener',
  'Driver',
  'General Handyman',
] as const;

export const PAYMENT_UNITS: ReadonlyArray<{ value: PaymentUnit; label: string }> = [
  { value: 'per_hour', label: 'Per Hour' },
  { value: 'per_day', label: 'Per Day' },
  { value: 'per_job', label: 'Per Job' },
  { value: 'per_month', label: 'Per Month' },
];

export const AVAILABILITY_MODES: ReadonlyArray<{ value: AvailabilityMode; label: string }> = [
  { value: 'immediate', label: 'Available Immediately' },
  { value: 'scheduled', label: 'Scheduled Dates' },
  { value: 'flexible', label: 'Flexible Hours' },
  { value: 'weekends', label: 'Weekends Only' },
];

export const SCHEDULE_TYPES: ReadonlyArray<{ value: ScheduleType; label: string }> = [
  { value: 'immediate', label: 'Immediate Start' },
  { value: 'scheduled', label: 'Scheduled Time Slot' },
  { value: 'flexible', label: 'Flexible Schedule' },
];
