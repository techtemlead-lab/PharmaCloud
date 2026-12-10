# PharmaCloud SaaS — মাল্টি-টেন্যান্ট ফার্মেসি, টেলিমেডিসিন ও ডিজিটাল E-Rx প্ল্যাটফর্ম

**PharmaCloud** একটি পূর্ণাঙ্গ **মাল্টি-টেন্যান্ট SaaS ফার্মেসি ম্যানেজমেন্ট, টেলিমেডিসিন, ডিজিটাল প্রেসক্রিপশন (E-Rx), পেশেন্ট পোর্টাল, রিয়েল-টাইম চ্যাট ও অটোমেটেড মেডিসিন রিমাইন্ডার** সিস্টেম। এই প্ল্যাটফর্মে একটি **SaaS Owner (Super Admin)** এর অধীনে একাধিক ফার্মেসি (Tenant) এবং তাদের শাখা (Branch), ডাক্তার, ফার্মাসিস্ট, ক্যাশিয়ার ও রোগীরা (Patient) আলাদা আলাদা পোর্টাল ও রোল-ভিত্তিক পারমিশন (RBAC) নিয়ে কাজ করতে পারে।

---

## সূচিপত্র

1. [এখন পর্যন্ত সম্পন্ন সকল ফিচার](#এখন-পর্যন্ত-সম্পন্ন-সকল-ফিচার)
2. [সকল ইউজার রোল ও তাদের কাজ](#সকল-ইউজার-রোল-ও-তাদের-কাজ)
3. [টেকনোলজি স্ট্যাক ও প্রজেক্ট স্ট্রাকচার](#টেকনোলজি-স্ট্যাক-ও-প্রজেক্ট-স্ট্রাকচার)
4. [রিয়েল-টাইম WebSocket ও Celery রিমাইন্ডার শিডিউলার](#রিয়েল-টাইম-websocket-ও-celery-রিমাইন্ডার-শিডিউলার)
5. [প্রধান পেজ ও রাউটসমূহ](#প্রধান-পেজ-ও-রাউটসমূহ)
6. [Docker দিয়ে রান করার নিয়ম](#docker-দিয়ে-রান-করার-নিয়ম)
7. [লোকাল সেটআপ (Docker ছাড়া)](#লোকাল-সেটআপ-docker-ছাড়া)
8. [ডেমো লগইন তথ্য (Seed Data)](#ডেমো-লগইন-তথ্য-seed-data)
9. [টেস্ট ও বিল্ড ভেরিফিকেশন](#টেস্ট-ও-বিল্ড-ভেরিফিকেশন)

---

## এখন পর্যন্ত সম্পন্ন সকল ফিচার

### ১. মাল্টি-টেন্যান্ট SaaS ও সাবস্ক্রিপশন সিস্টেম
- নতুন ফার্মেসি সেলফ-সার্ভিস সাইনআপ (`/signup`, `/register`) এবং কাস্টম সাবডোমেইন ব্র্যান্ডিং (`/branding`, `/t/[slug]`)।
- একাধিক সাবস্ক্রিপশন প্ল্যান, প্ল্যান-ভিত্তিক ফিচার গেটিং (যেমন: `telemedicine` ফিচার লক/আনলক), ইনভয়েস ও পেমেন্ট ট্র্যাকিং (`/subscriptions`, `/subscribers`, `/billing`)।
- প্ল্যাটফর্ম-লেভেল গ্লোবাল মনিটরিং ও টেন্যান্ট অ্যানালিটিক্স (`/monitoring`, `/monitoring/[tenantId]`, `/system-health`)।

### ২. ইনভেন্টরি, র‍্যাক ম্যাপ, পারচেজ ও POS বিলিং
- ওষুধের ক্যাটালগ, ক্যাটাগরি, সাপ্লায়ার এবং ফিজিক্যাল র‍্যাক/শেল্ফ ম্যানেজমেন্ট (`/inventory`, `/inventory/medicines`, `/inventory/categories`, `/inventory/racks`, `/inventory/suppliers`)।
- ব্যাচ-ভিত্তিক স্টক ট্র্যাকিং, লো-স্টক ও এক্সপায়ারি অ্যালার্ট (`/api/inventory/alerts/`)।
- স্টক-ইন/পারচেজ ম্যানেজমেন্ট (`/pos/purchases`) এবং দ্রুত POS বিলিং কার্ট (`/pos`)।
- ডাক্তারের দেওয়া ডিজিটাল E-Rx থেকে ১ ক্লিকেই ইন-স্টক ওষুধ **Send to POS Cart** করার সুবিধা।
- অনলাইন পেশেন্ট অর্ডার ও কাউন্টার সেলস অর্ডার কিউ (`/pos/orders`)।

### ৩. টেলিমেডিসিন ও নোটপ্যাড-স্টাইল ডিজিটাল E-Rx সিস্টেম
- **আলাদা Appointments & Queue পেজ (`/telemedicine`)**: রোগীর বুকিং রিকোয়েস্ট দেখা, স্ট্যাটাস ফিল্টার (`All`, `Pending Confirm`, `Confirmed`, `Completed`), সার্চ, রোগীর সম্পূর্ণ ক্লিনিক্যাল ইতিহাস ও অ্যালার্জি দেখা এবং **Confirm & Meet** মডালের মাধ্যমে সময় ও Google Meet লিংক সেট করা।
- **আলাদা Issued Digital E-Prescriptions পেজ (`/telemedicine/erx` ও `/doctor/erx`)**: ইস্যু করা সকল ডিজিটাল প্রেসক্রিপশন সার্চ/ফিল্টার (`All`, `Ready for POS`, `Dispensed`, `With Lab Tests`), এডিট, ডিলিট ও POS-এ পাঠানো।
- **ডক্টর নোটপ্যাড মডাল (`PrescriptionPadModal` + `DoctorPrescriptionPad`)**: ক্লিনিক্যাল A4 নোটপ্যাড স্টাইলে যেখানে ডাক্তার সরাসরি যেকোনো ফিল্ড লিখতে, আপডেট করতে ও ডিলিট করতে পারেন:
  - ডাক্তারের নাম, ডিগ্রি/চেম্বার লাইন, তারিখ ও ইউনিক রেফারেন্স কোড (`Ref`)
  - রোগীর নাম, জেন্ডার, বয়স, ওজন
  - Chief Complaints ও Investigation / Lab Tests (দ্রুত প্রিসেট চিপসসহ)
  - Diagnosis ও General Advice
  - `℞` সেকশনে একাধিক ওষুধ (ক্যাটালগ থেকে পিক করা বা কাস্টম লেখা, ডোজ `1+0+1`, বাংলা/ইংরেজি খাবার নিয়ম, মেয়াদ, অটো Qty ক্যালকুলেশন)
  - ড্রাগ অ্যালার্জি কনফ্লিক্ট ওয়ার্নিং (রোগীর প্রোফাইলের অ্যালার্জির সাথে মিললে লাল সতর্কবার্তা)
  - Follow-up সময়, ভেরিফায়েড ডিজিটাল সিগনেচার, QR কোড এবং `@media print` A4 প্রিন্ট সাপোর্ট।

### ৪. পেশেন্ট সেলফ-সার্ভিস পোর্টাল (`/patient-portal/*`)
- **ডাক্তার ও অ্যাপয়েন্টমেন্ট (`/patient-portal/doctors`)**: স্পেশালিস্ট ডাক্তার তালিকা, ৩০ মিনিটের ফ্রি ক্যালেন্ডার স্লট দেখে বুকিং, কনফার্মড Google Meet লিংক ও অ্যাপয়েন্টমেন্ট থেকে সরাসরি **View Prescription**।
- **প্রেসক্রিপশন সেন্টার (`/patient-portal/prescriptions`)**: ডিজিটাল E-Rx সার্চ ও ফিল্টার (`All`, `Ready to Order`, `Ordered`, `With Lab Tests`), ওষুধের পরিমাণ কম-বেশি করে সরাসরি ফার্মেসিতে অর্ডার, কাগজের প্রেসক্রিপশন আপলোড, এবং কনফার্মড কনসালটেশনের শিট দেখা।
- **রেফারেন্স ডিজাইনের Read-Only প্রিন্টেবল প্রেসক্রিপশন মডাল (`PatientPrescriptionModal`)**: ডাক্তার অ্যাপয়েন্টমেন্ট কনফার্ম করলে বা E-Rx লিখলে রোগী সাথে সাথে তা দেখতে পায় এবং ক্লিক করলে একদম অরিজিনাল ক্লিনিক্যাল শিট ডিজাইনে **Print / Save PDF** সহ ওপেন হয়।
- **ডেইলি ডোজ ট্র্যাকার (`/patient-portal/courses`)**: সময় অনুযায়ী ডিফল্ট ডোজ স্লট (`Morning`, `Afternoon`, `Evening`, `Night`), `Taken` / `Missed` লগিং, অ্যাডহেরেন্স % এবং Day-9 রিফিল অ্যালার্ট।
- **অনলাইন মেডিসিন অর্ডার (`/patient-portal/orders`)**: ইন-স্টক ওষুধ ১ ক্লিকে কার্টে যোগ করে অনলাইন অর্ডার (`bKash / Mobile Banking`, `Card`, `Cash on Delivery`) ও ইনভয়েস ট্র্যাকিং।
- **হেলথ প্রোফাইল ও অ্যালার্ট (`/patient-portal`)**: ব্যক্তিগত তথ্য (নাম, জেন্ডার, জন্মতারিখ, ব্লাড গ্রুপ, ঠিকানা) ও ক্লিনিক্যাল সেফটি প্রোফাইল (ড্রাগ অ্যালার্জি, ক্রনিক রোগ, চলমান ওষুধ, জরুরি নোট) লাইভ এডিট ও সেভ (`PATCH /api/patient-portal/profile/`) করার সুবিধা।

### ৫. রিয়েল-টাইম নোটিফিকেশন সেন্টার ও লাইভ চ্যাট
- **Notifications মেনু ও আলাদা পেজ (`/notifications`)**: সব রোলের সাইডবারে আনরিড ব্যাজসহ নোটিফিকেশন মেনু এবং টপবার বেল ড্রপডাউন থেকে **Show all notifications →** লিংক।
  - সিভিয়ারিটি ফিল্টার: **All**, **Confirmed** (সবুজ), **Warning** (হলুদ), **Danger** (লাল), **Info** (নীল)
  - **All / Unread / Read** ফিল্টার, সার্চ, **Mark Read**, **Mark All Read** এবং রোগীদের জন্য সরাসরি **View Prescription** বাটন।
- **রিয়েল-টাইম লাইভ চ্যাট (`/chat`)**: ডাক্তার ও রোগীর মধ্যে Django Channels WebSocket-এর মাধ্যমে তাৎক্ষণিক মেসেজিং, টাইপিং ইন্ডিকেটর, আনরিড কাউন্ট এবং রিয়েল-টাইম রিড রিসিপ্ট।

### ৬. RBAC নিরাপত্তা, অডিট লগ ও ব্যাকগ্রাউন্ড অটোমেশন
- গ্র্যানুলার **RBAC Matrix** (`/rbac`), স্টাফ ও রোল ম্যানেজমেন্ট (`/staff`), এবং সকল কাজের পূর্ণাঙ্গ **Audit Logs** (`/audit-logs`)।
- ডাক্তারদের জন্য ডিফল্ট বেসলাইন পারমিশন (`telemedicine.consult`, `patients.manage`) ও অটোমেটিক রোল অ্যাসাইনমেন্ট।
- **Celery + Redis** দিয়ে অটোমেটেড ডোজ রিমাইন্ডার, কোর্স রিফিল ও অ্যাপয়েন্টমেন্ট রিমাইন্ডার শিডিউলিং (ড্যাশবোর্ড থেকেও ম্যানুয়ালি **"Run Dose Reminders"** ট্রিগার করা যায়)।
- **Docker Compose** (৬টি কন্টেইনার: PostgreSQL 16, Redis 7, Daphne ASGI Backend, Celery Worker, Celery Beat, Next.js Frontend)।

---

## সকল ইউজার রোল ও তাদের কাজ

| রোল (Role) | মূল দায়িত্ব | প্রধান পেজসমূহ |
| :--- | :--- | :--- |
| **SaaS Owner (Super Admin)** | পুরো SaaS প্ল্যাটফর্ম পরিচালনা, সব টেন্যান্ট/সাবস্ক্রাইবার মনিটরিং, প্ল্যান ও ফিচার কনফিগারেশন, বিলিং | `/dashboard`, `/monitoring`, `/tenants`, `/subscriptions`, `/subscribers`, `/billing`, `/system-health`, `/notifications` |
| **Pharmacy Owner / Manager** | নিজ ফার্মেসি ও শাখা পরিচালনা, স্টাফ/ডাক্তার তৈরি, RBAC পারমিশন, ইনভেন্টরি/র‍্যাক/পারচেজ, POS, টেলিমেডিসিন ও E-Rx তদারকি | `/dashboard`, `/pos`, `/pos/orders`, `/pos/purchases`, `/inventory/*`, `/patients`, `/telemedicine`, `/telemedicine/erx`, `/staff`, `/branches`, `/branding`, `/rbac`, `/audit-logs`, `/chat`, `/notifications` |
| **Pharmacist / Staff / Cashier** | POS বিলিং, অনলাইন/কাউন্টার অর্ডার প্রসেস, পেপার প্রেসক্রিপশন ভেরিফিকেশন, স্টক-ইন ও রোগীর কোর্স পরিচালনা | `/dashboard`, `/pos`, `/pos/orders`, `/pos/purchases`, `/inventory`, `/patients`, `/telemedicine`, `/telemedicine/erx`, `/chat`, `/notifications` |
| **Doctor** | কনসালটেশন কিউ পরিচালনা, অ্যাপয়েন্টমেন্ট কনফার্ম ও Google Meet লিংক যোগ, নোটপ্যাড থেকে E-Rx ও ল্যাব টেস্ট লেখা, শিডিউল সেট করা, রোগীর সাথে চ্যাট ও আর্নিংস দেখা | `/dashboard`, `/telemedicine`, `/doctor/schedule`, `/doctor/erx`, `/patients`, `/doctor/earnings`, `/doctor/profile`, `/chat`, `/notifications` |
| **Patient** | স্পেশালিস্ট ডাক্তার বুকিং, Google Meet-এ জয়েন, প্রিন্টেবল E-Rx দেখা ও ওষুধ অর্ডার, ডেইলি ডোজ লগ, হেলথ/অ্যালার্জি প্রোফাইল এডিট, ডাক্তারের সাথে চ্যাট ও নোটিফিকেশন দেখা | `/dashboard`, `/patient-portal`, `/patient-portal/doctors`, `/patient-portal/prescriptions`, `/patient-portal/courses`, `/patient-portal/orders`, `/chat`, `/notifications` |

---

## টেকনোলজি স্ট্যাক ও প্রজেক্ট স্ট্রাকচার

### Backend (`Backend/`)
- **Framework**: Django `6.1.4`, Django REST Framework `3.18.3`, SimpleJWT, `drf-spectacular` (OpenAPI/Swagger)
- **Realtime & Async**: Daphne ASGI server, Django Channels (`4.2+`), `channels-redis` (`RedisPubSubChannelLayer`), Celery (`5.4+`), Redis
- **Database**: PostgreSQL 16 (Docker/Production) ও SQLite (লোকাল ডেভেলপমেন্ট ফলব্যাক)
- **অ্যাপসমূহ**:
  - `core/` — Authentication (`MultiActorJWTAuthentication`), RBAC Permissions, WebSocket Auth, Realtime Push Helpers, Schema, Seeder ও Test Suite
  - `tenants/` — Tenant, Branch, User, Role, AuditLog
  - `subscriptions/` — SubscriptionPlan, PlanFeature, TenantSubscription, SubscriptionInvoice
  - `pharmacy/` — MedicineCategory, Medicine, Rack, Supplier, StockBatch, Purchase, SalesOrder
  - `patients/` — Patient, PatientAccount, PatientMedicalProfile, Prescription, TelemedicineAppointment, EPrescription, MedicationCourse, MedicationDoseLog, RefillReminder, SmartNotification, ChatMessage, WebSocket Consumers & Celery Tasks

### Frontend (`Fontend/`)
- **Framework**: Next.js (App Router + Webpack build), React, TypeScript
- **State & Data**: Redux Toolkit + RTK Query (`pharmacyApi.ts`) + WebSocket Auto Cache Invalidation (`useRealtimeNotifications.ts`)
- **UI & Styling**: Tailwind CSS, Lucide Icons, Motion (`motion/react`), Recharts, `qrcode.react`, Sonner Toasts, `next-themes` (Light/Dark Mode)

### ফোল্ডার স্ট্রাকচার
```text
SaaS-Pharmacy/
├── Backend/                  # Django + DRF + Channels + Celery ব্যাকএন্ড
│   ├── core/
│   ├── patients/
│   ├── pharmacy/
│   ├── saascore/
│   ├── subscriptions/
│   ├── tenants/
│   ├── Dockerfile
│   ├── entrypoint.sh
│   └── requirements.txt
├── Fontend/                  # Next.js ফ্রন্টএন্ড (ফোল্ডার নাম: Fontend)
│   ├── src/
│   │   ├── app/              # সকল পেজ রাউট (৪০টি স্ট্যাটিক/ডাইনামিক রাউট)
│   │   ├── components/       # ড্যাশবোর্ড, টেলিমেডিসিন, পেশেন্ট, POS ও UI কম্পোনেন্ট
│   │   ├── hooks/            # WebSocket রিয়েল-টাইম হুক
│   │   ├── lib/              # RBAC, নোটিফিকেশন ক্লাসিফায়ার, WS বিল্ডার, Utils
│   │   ├── store/            # Redux স্টোর ও RTK Query API
│   │   └── types/            # TypeScript স্কিমা টাইপ
│   └── Dockerfile
├── docker-compose.yml        # ৬-সার্ভিস Docker সেটআপ
├── .env.example              # এনভায়রনমেন্ট টেমপ্লেট
└── README.md
```

---

## রিয়েল-টাইম WebSocket ও Celery রিমাইন্ডার শিডিউলার

### WebSocket এন্ডপয়েন্টসমূহ (JWT Token অথেনটিকেটেড)
- `ws/notifications/?token=<JWT>` — রিয়েল-টাইম নোটিফিকেশন, আনরিড কাউন্ট সিঙ্ক, চ্যাট অ্যালার্ট এবং ড্যাশবোর্ড অটো-রিফ্রেশ
- `ws/chat/<patient_id>/<doctor_id>/?token=<JWT>` — ডাক্তার ও রোগীর লাইভ চ্যাট, টাইপিং স্টেটাস ও রিড রিসিপ্ট

### Celery Beat শিডিউল্ড টাস্কসমূহ (`Asia/Dhaka` টাইমজোন)
1. **সকালের ডোজ রিমাইন্ডার (`08:00 AM`)**: `patients.tasks.send_scheduled_dose_reminders` (`slot='MORNING'`)
2. **দুপুরের ডোজ রিমাইন্ডার (`02:00 PM`)**: `patients.tasks.send_scheduled_dose_reminders` (`slot='AFTERNOON'`)
3. **রাতের ডোজ রিমাইন্ডার (`09:00 PM`)**: `patients.tasks.send_scheduled_dose_reminders` (`slot='NIGHT'`)
4. **কোর্স রিফিল ইভ্যালুয়েটর (প্রতি ঘণ্টায় `:00`)**: `patients.tasks.run_course_refill_scheduler`
5. **বকেয়া রিফিল ডিসপ্যাচার (`09:00 AM`)**: `patients.tasks.dispatch_due_refill_reminders`
6. **আসন্ন অ্যাপয়েন্টমেন্ট রিমাইন্ডার (প্রতি ১৫ মিনিটে)**: `patients.tasks.send_upcoming_appointment_reminders`

---

## প্রধান পেজ ও রাউটসমূহ

- **পাবলিক ও অথ**: `/`, `/login`, `/register`, `/signup`, `/t/[slug]`
- **ড্যাশবোর্ড**: `/dashboard` (লগইন করা ইউজারের রোল অনুযায়ী অটো-রেন্ডার হয়)
- **সকলের জন্য**: `/notifications`, `/chat`
- **টেলিমেডিসিন ও ডাক্তার**: `/telemedicine` (Appointments & Queue), `/telemedicine/erx` (Issued E-Rx), `/doctor/erx`, `/doctor/schedule`, `/doctor/earnings`, `/doctor/profile`
- **পেশেন্ট পোর্টাল**: `/patient-portal` (Health Profile & Alerts), `/patient-portal/doctors`, `/patient-portal/prescriptions`, `/patient-portal/courses`, `/patient-portal/orders`
- **ফার্মেসি অপারেশনস**: `/pos`, `/pos/orders`, `/pos/purchases`, `/inventory`, `/inventory/medicines`, `/inventory/categories`, `/inventory/racks`, `/inventory/suppliers`, `/patients`
- **টেন্যান্ট ও SaaS অ্যাডমিন**: `/staff`, `/branches`, `/branding`, `/rbac`, `/audit-logs`, `/subscriptions`, `/subscribers`, `/billing`, `/tenants`, `/monitoring`, `/monitoring/[tenantId]`, `/system-health`

---

## Docker দিয়ে রান করার নিয়ম

প্রজেক্ট রুটে `.env.example` কপি করে `.env` তৈরি করুন (প্রয়োজন হলে) এবং Docker Compose চালান:

```bash
docker-compose up --build
```

লোকাল মেশিনের ডিফল্ট PostgreSQL (`5432`) বা Redis (`6379`) পোর্টের সাথে কনফ্লিক্ট এড়াতে `docker-compose.yml`-এ হোস্ট পোর্ট এভাবে কনফিগার করা আছে:

| সার্ভিস | কন্টেইনার নাম | হোস্ট পোর্ট |
| :--- | :--- | :--- |
| Frontend (Next.js) | `pharmacloud_frontend` | `http://localhost:3000` |
| Backend (Daphne ASGI + WS) | `pharmacloud_backend` | `http://localhost:8000` |
| PostgreSQL 16 | `pharmacloud_postgres` | `localhost:5433` (`.env` দিয়ে পরিবর্তনযোগ্য) |
| Redis 7 | `pharmacloud_redis` | `localhost:6380` (`.env` দিয়ে পরিবর্তনযোগ্য) |
| Celery Worker | `pharmacloud_celery_worker` | — |
| Celery Beat | `pharmacloud_celery_beat` | — |

- API Documentation (Swagger UI): `http://localhost:8000/api/docs/`
- Health Check Endpoint: `http://localhost:8000/api/health/`

---

## লোকাল সেটআপ (Docker ছাড়া)

### ১. Backend চালানো
```powershell
cd Backend
.\env\Scripts\python.exe manage.py migrate
.\env\Scripts\python.exe manage.py seed_dummy_data
.\env\Scripts\python.exe manage.py runserver 8000
```
*(WebSocket সহ ASGI চালাতে চাইলে: `.\env\Scripts\daphne.exe -b 0.0.0.0 -p 8000 saascore.asgi:application`)*

### ২. Frontend চালানো
```powershell
cd Fontend
npm install
npm run dev
```
অতঃপর ব্রাউজারে `http://localhost:3000` ওপেন করুন।

---

## ডেমো লগইন তথ্য (Seed Data)

`seed_dummy_data` কমান্ড চালানোর পর নিচের ডেমো অ্যাকাউন্টগুলো দিয়ে প্রতিটি রোল টেস্ট করতে পারবেন:

| রোল / অ্যাকাউন্ট | ইমেইল | পাসওয়ার্ড | টেন্যান্ট / নোট |
| :--- | :--- | :--- | :--- |
| **Super Admin (SaaS Owner)** | `root@saaspharmacy.test` | `Admin@1234` | গ্লোবাল প্ল্যাটফর্ম |
| **Pharmacy Owner** | `tariq@dhakacare.test` | `Staff@1234` | `dhaka-care` |
| **Pharmacist** | `farhana@dhakacare.test` | `Staff@1234` | `dhaka-care` |
| **Cashier** | `rafiq@dhakacare.test` | `Staff@1234` | `dhaka-care` |
| **Doctor** | `dr.karim@dhakacare.test` | `Staff@1234` | `dhaka-care` |
| **Patient** | `sadia.rahman@patient.test` | `Patient@1234` | `dhaka-care` (লিংকড পেশেন্ট) |
| **অন্য টেন্যান্ট (Staff)** | `nusrat@greenlife.test` | `Staff@1234` | `green-life` |

---

## টেস্ট ও বিল্ড ভেরিফিকেশন

### Backend চেক ও ইউনিট টেস্ট (৩০টি টেস্ট)
```powershell
cd Backend
.\env\Scripts\python.exe manage.py check
.\env\Scripts\python.exe manage.py test core.tests
```

### Frontend টাইপচেক ও প্রোডাকশন বিল্ড (৪০টি রাউট)
```powershell
cd Fontend
npx tsc --noEmit
npx next build --webpack
```
