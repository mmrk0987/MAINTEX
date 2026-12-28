# নতুন Firebase প্রজেক্ট সেটআপ গাইড (Default Firestore)

পুরনো ডাটাবেজ কনফিগ (`firebase-applet-config.json`) কোডবেস থেকে সরিয়ে নেওয়া হয়েছে। এখন অ্যাপটি ক্লায়েন্ট ও সার্ভার উভয় দিক থেকে এনভায়রনমেন্ট ভেরিয়েবল পড়ে নতুন Firebase প্রজেক্টের **(default)** Firestore ডাটাবেজে সংযোগ করবে।

---

## ১. নতুন Firebase প্রজেক্ট ও Default Firestore তৈরি

1. [Firebase Console](https://console.firebase.google.com/)-এ গিয়ে আপনার নতুন প্রজেক্ট খুলুন বা তৈরি করুন।
2. **Build → Firestore Database → Create database**-এ গিয়ে **(default)** ডাটাবেজ তৈরি করুন (Production mode-এ শুরু করা নিরাপদ)।
3. **Project Settings → General → Your apps**-এ একটি **Web App** যোগ করে নিচের কনফিগ মানগুলো কপি করুন:
   - `apiKey`
   - `authDomain`
   - `projectId`
   - `storageBucket`
   - `messagingSenderId`
   - `appId`
   - `measurementId` *(ঐচ্ছিক)*

---

## ২. এনভায়রনমেন্ট ভেরিয়েবল সেট করা

আপনার Environment / Secrets প্যানেলে (অথবা লোকাল `.env` ফাইলে) নিচের ভেরিয়েবলগুলো বসান (তালিকা `.env.example`-এও আছে):

```env
# Client (Vite)
VITE_FIREBASE_API_KEY=""
VITE_FIREBASE_AUTH_DOMAIN=""
VITE_FIREBASE_PROJECT_ID=""
VITE_FIREBASE_STORAGE_BUCKET=""
VITE_FIREBASE_MESSAGING_SENDER_ID=""
VITE_FIREBASE_APP_ID=""
VITE_FIREBASE_MEASUREMENT_ID=""
# ডিফল্ট Firestore ডাটাবেজের জন্য খালি রাখুন অথবা "(default)" দিন
VITE_FIREBASE_FIRESTORE_DATABASE_ID="(default)"

# Server (Express token verification)
FIREBASE_PROJECT_ID=""
```

> মানগুলো সেট করার পর সার্ভার/অ্যাপ রিস্টার্ট করুন।

---

## ৩. Google Sign-In ও Authorized Domains সেটআপ

1. Firebase Console → **Build → Authentication → Sign-in method**-এ যান।
2. **Google** প্রোভাইডারটি **Enable** করুন এবং Support Email নির্বাচন করে সেভ করুন।
3. **Authentication → Settings → Authorized domains → Add domain**-এ নিচের ডোমেইনগুলো যোগ করুন:
   - `ais-dev-oghd7izsfkpa6jmxbvmson-103289944420.asia-southeast1.run.app`
   - `ais-pre-oghd7izsfkpa6jmxbvmson-103289944420.asia-southeast1.run.app`
   - আপনার কাস্টম ডোমেইন থাকলে সেটিও যোগ করুন (যেমন: `maintex.ai.studio`)
   - লোকাল ডেভেলপমেন্টের জন্য `localhost` সাধারণত আগে থেকেই থাকে।

---

## ৪. `firestore.rules` ডিপ্লয় করা

এই প্রজেক্টের `firestore.rules` ফাইলে ডায়নামিক `$(database)` পাথ ব্যবহার করা হয়েছে, তাই এটি `(default)` বা `maintex-org` উভয় ডাটাবেজেই কোনো পরিবর্তন ছাড়াই কাজ করবে।

> **গুরুত্বপূর্ণ:** আপনার `VITE_FIREBASE_FIRESTORE_DATABASE_ID` এখন **`maintex-org`** সেট করা আছে। শুধু `(default)` ডাটাবেজে রুলস পাবলিশ করলে `Missing or insufficient permissions.` এরর দেখা যাবে—অবশ্যই **`maintex-org`** ডাটাবেজেই রুলস পাবলিশ করতে হবে।

### পদ্ধতি ক — Firebase Console থেকে (সহজ)
1. **Build → Firestore Database**-এ গিয়ে উপরের ড্রপডাউন থেকে **`maintex-org`** ডাটাবেজটি সিলেক্ট করুন।
2. **Rules** ট্যাবে যান।
3. এই রিপোর `firestore.rules` ফাইলের সম্পূর্ণ কনটেন্ট কপি করে পেস্ট করুন।
4. **Publish** বাটনে ক্লিক করুন (পাবলিশ হতে ৩০-৬০ সেকেন্ড লাগতে পারে)।

### পদ্ধতি খ — Firebase CLI থেকে (named database সহ)
প্রজেক্টের রুটে `firebase.json` তৈরি করে `database` হিসেবে `maintex-org` দিন:
```json
{
  "firestore": {
    "database": "maintex-org",
    "rules": "firestore.rules"
  }
}
```
তারপর চালান:
```bash
npm install -g firebase-tools
firebase login
firebase use maintex-firestore
firebase deploy --only firestore:rules
```

> **নোট (Super Admin ইমেইল):** বর্তমানে `firestore.rules` ও `src/types.ts`-এ সুপার অ্যাডমিন ইমেইল হিসেবে `mdmahfuj0987@gmail.com` সেট করা আছে। ভবিষ্যতে পরিবর্তন করলে দুটি জায়গাতেই একসাথে আপডেট করে রুলস পুনরায় ডিপ্লয় করবেন।
>
> **নিরাপত্তা রিভিউ নোট:** নতুন প্রজেক্টে Google Sign-In সফলভাবে চালু হওয়ার পর `firestore.rules` পুনরায় রিভিউ করে নেওয়া এবং `src/middleware/auth.ts`-এর পুরনো মাইগ্রেশন ফলব্যাক অংশটি প্রয়োজনে শক্তিশালী/অপসারণ করা ভালো।

---

## ৫. সেটআপ যাচাইয়ের চেকলিস্ট

1. অ্যাপ খুলে **Continue with Google** দিয়ে লগইন করুন (কোনো `auth/unauthorized-domain` এরর না আসা নিশ্চিত করুন)।
2. একটি কোম্পানি ওয়ার্কস্পেস তৈরি বা খুলুন এবং পেজ রিফ্রেশ করে দেখুন ডেটা Firestore **(default)** ডাটাবেজে সংরক্ষিত থাকছে কি না।
3. Firebase Console → **Firestore Database → Data** ট্যাবে গিয়ে `companies` ও সংশ্লিষ্ট ডকুমেন্ট তৈরি হয়েছে কি না যাচাই করুন।
4. কোনো `permission-denied` এরর দেখা গেলে ব্রাউজার কনসোল ও `firestore.rules` পাবলিশ হয়েছে কি না পরীক্ষা করুন।
