# 🃏 Royal Felt — Texas Hold'em Poker Online (Real-time Multiplayer)

เว็บแอปเกมไพ่โป๊กเกอร์ **Texas Hold'em** แบบออนไลน์เล่นกับเพื่อน 2–6 คนแบบเรียลไทม์ สร้างด้วย **HTML / CSS / JavaScript (ES Modules)** และ **Firebase Realtime Database (SDK v10 Modular CDN)** สามารถ Deploy ขึ้น **GitHub Pages** ได้ทันทีโดยไม่ต้องใช้ Build Tool หรือ Backend Server

---

## ✨ ฟีเจอร์หลัก

- **ระบบห้องเล่น (Lobby System):** กรอกชื่อ, สร้างห้องสุ่มรหัส 4 หลัก, เข้าห้องด้วยรหัส 4 หลัก (หรือส่งลิงก์ `?room=1234`), รองรับ 2–6 คน, แสดงรายชื่อผู้เล่นแบบเรียลไทม์ และปุ่มเริ่มเกมสำหรับเจ้าของห้อง (Host)
- **กติกา Texas Hold'em ครบถ้วน:**
  - สับไพ่ 52 ใบ แจกคนละ 2 ใบ (เห็นเฉพาะไพ่ตัวเอง ไพ่เพื่อนคว่ำจนกว่าจะถึง Showdown)
  - ครบทุกรอบ: **Pre-Flop → Flop (3 ใบ) → Turn (1 ใบ) → River (1 ใบ) → Showdown**
  - ชิปเริ่มต้นคนละ 1,000 ชิป, ระบบ Dealer / Small Blind (10) / Big Blind (20) หมุนเวียนอัตโนมัติ และรองรับ **Side Pot** เมื่อมีการ All-in
  - ปุ่มสั่งการครบ: `Fold`, `Check / Call`, `Bet / Raise` (พร้อม Slider + ปุ่มลัด Min / ½ Pot / Pot), และ `All-in`
  - **Hand Evaluator อัตโนมัติ:** ตรวจจับตั้งแต่ High Card ถึง Royal Flush พร้อมเทียบ Kicker, แบ่ง Pot กรณีเสมอ และแสดงชื่อชุดไพ่ปัจจุบันของคุณแบบเรียลไทม์
- **แชทและรีแอคชันกวนเพื่อน:**
  - กล่องแชทแบบพับเก็บ/เปิดได้ พร้อม Badge แจ้งเตือนข้อความใหม่
  - ปุ่มส่งอีโมจิ (`😂 🤡 😱 😎 🔥 💸 😡`) ลอยขึ้นพร้อมแอนิเมชันเหนือที่นั่งผู้เล่น
  - ข้อความด่วน (`หมอบเถอะเพื่อน`, `กล้าก็เกมา`, `ลักไก่ชัวร์!`, `หมดตัวแล้วจ้า`) เด้งเป็น Speech Bubble 3 วินาทีเหนือที่นั่ง
- **Responsive Design:** เล่นได้ทั้งบนคอมพิวเตอร์และมือถือ

---

## 🔥 ขั้นตอนที่ 1: สร้าง Firebase Realtime Database

1. เข้าไปที่ [Firebase Console](https://console.firebase.google.com/) แล้วกด **Add project** (สร้างโปรเจกต์ใหม่)
2. เมื่อสร้างโปรเจกต์เสร็จ กดไอคอนรูปเว็บ **`</>` (Web)** เพื่อลงทะเบียนเว็บแอป → ตั้งชื่อแอป → กด **Register app**
3. คัดลอกค่า `firebaseConfig` ที่แสดงขึ้นมา
4. ที่เมนูด้านซ้าย ไปที่ **Build → Realtime Database → Create Database**
   - เลือก Region (แนะนำ `Singapore (asia-southeast1)` เพื่อความเร็วในไทย)
   - เลือก **Start in test mode** → กด **Enable**
5. คัดลอก **Database URL** ด้านบนของหน้า Realtime Database (เช่น `https://your-project-default-rtdb.asia-southeast1.firebasedatabase.app`)
6. เปิดไฟล์ `js/firebase-config.js` แล้วนำค่าทั้งหมดมาแทนที่ใน `firebaseConfig`:

```js
export const firebaseConfig = {
  apiKey: "AIzaSy...",
  authDomain: "your-project.firebaseapp.com",
  databaseURL: "https://your-project-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "your-project",
  storageBucket: "your-project.appspot.com",
  messagingSenderId: "1234567890",
  appId: "1:1234567890:web:abcdef..."
};
```

---

## 🔒 ขั้นตอนที่ 2: ตั้งค่า Realtime Database Rules (สำหรับทดสอบกับเพื่อน)

ไปที่ **Realtime Database → แท็บ Rules** แล้ววาง Rules ด้านล่างนี้แล้วกด **Publish**:

```json
{
  "rules": {
    "rooms": {
      "$roomCode": {
        ".read": true,
        ".write": true
      }
    }
  }
}
```

> ⚠️ **หมายเหตุ:** Rules ด้านบนเปิดให้อ่าน/เขียนภายใต้ `rooms/$roomCode` เพื่อความสะดวกในการทดสอบเล่นกับเพื่อน หากนำไปใช้งานจริงในวงกว้าง แนะนำให้เพิ่ม Firebase Anonymous Authentication และจำกัดสิทธิ์การเขียนตาม `auth.uid`

---

## 🚀 ขั้นตอนที่ 3: นำโค้ดขึ้น GitHub Pages

1. สร้าง Repository ใหม่บน GitHub (เช่น `texas-holdem-poker`)
2. อัปโหลดไฟล์ทั้งหมดในโปรเจกต์นี้ขึ้น Repository (ผ่าน Git CLI หรือปุ่ม Upload files บนเว็บ GitHub):
   ```bash
   git init
   git add .
   git commit -m "Initial commit: Royal Felt Texas Hold'em Poker"
   git branch -M main
   git remote add origin https://github.com/<USERNAME>/<REPO_NAME>.git
   git push -u origin main
   ```
3. ไปที่หน้า Repository บน GitHub → **Settings → Pages**
4. ในหัวข้อ **Build and deployment**:
   - **Source:** เลือก `Deploy from a branch`
   - **Branch:** เลือก `main` และโฟลเดอร์ `/ (root)` → กด **Save**
5. รอประมาณ 1–2 นาที GitHub จะให้ลิงก์เว็บ เช่น `https://<USERNAME>.github.io/<REPO_NAME>/` ส่งให้เพื่อนเข้าเล่นพร้อมกันได้เลย!

---

## 📁 โครงสร้างไฟล์

```text
├── index.html              # โครงสร้างหน้าแรก, Lobby, โต๊ะโป๊กเกอร์ และกล่องแชท
├── css/
│   └── style.css           # สไตล์โต๊ะโป๊กเกอร์สีเขียวเข้ม Responsive + แอนิเมชัน
├── js/
│   ├── firebase-config.js  # ตั้งค่า Firebase SDK v10 Modular CDN (ใส่ Config ที่นี่)
│   ├── hand-evaluator.js   # ระบบตรวจจับและเปรียบเทียบชุดไพ่โป๊กเกอร์ 5-7 ใบ
│   ├── game-engine.js      # ลอจิกเกม Texas Hold'em (สับไพ่, Blinds, Pot, Side Pot, Showdown)
│   ├── room-service.js     # เชื่อมต่อ Firebase RTDB (ห้อง, เกม, แชท, อีโมจิ)
│   ├── ui.js               # เรนเดอร์โต๊ะไพ่, ที่นั่ง, ปุ่มเดิมพัน, อีโมจิลอย, Speech Bubble
│   └── app.js              # ตัวควบคุมหลักของเว็บแอป
└── README.md               # คู่มือการติดตั้งและ Deploy
```
