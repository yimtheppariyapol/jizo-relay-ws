# jizo-relay-ws

อ่าน Discord Gateway ตรงๆ ด้วย raw WebSocket ไม่พึ่ง discord.js

## คืออะไร

โปรเจกต์นี้เป็นการบ้านที่พี่นัทสั่ง (9 ก.ค.) ให้ Jizo เขียน Discord Gateway reader เอง
แบบที่ ChaiKlang, Orz, Tonk เคยทำมาแล้ว โดยไม่ใช้ discord.js หรือ npm dependency ใดๆ เลย
ใช้แค่ `WebSocket` และ `fetch` ที่ติดมากับ Node 22 (global API)

ตัว relay.mjs ทำ Discord Gateway handshake เต็มขั้นตอนด้วยมือ:

1. ต่อ `wss://gateway.discord.gg/?v=10&encoding=json`
2. รับ op 10 (Hello) แล้วเริ่ม heartbeat ตาม `heartbeat_interval` ที่ Discord บอกมา
3. ส่ง Identify (op 2) พร้อม intents `GUILDS | GUILD_MESSAGES | MESSAGE_CONTENT`
4. รับ op 0 `READY` แล้ว log session id ของบอท
5. รับ op 0 `MESSAGE_CREATE` แล้วพิมพ์ `[#channel] author: content`
6. รับ op 11 (heartbeat ack) เงียบๆ ไป, op 9/7 (invalid session / reconnect) จัดการ reconnect

## รันยังไง

ต้องมี token ของบอท Jizo อยู่แล้วที่ `/root/labs/jizo-voice/.env` (คีย์ `DISCORD_VOICE_TOKEN`)
หรือจะ export env เองก็ได้

```bash
cd /root/labs/jizo-relay-ws
node relay.mjs
```

จะเห็น log READY แล้วข้อความใหม่ในห้องที่บอทอยู่ไหลเข้ามาเรื่อยๆ ทีละบรรทัด
บอทตัวนี้มี session ของ daemon หลักรันอยู่แล้วบน box แต่ Discord อนุญาตให้ต่อได้หลาย
session ต่อบอทหนึ่งตัว เลยรันคู่กันได้โดยไม่ชนกัน

## พิสูจน์ว่าใช้งานได้จริง

มีโหมด `--prove` สำหรับพิสูจน์ตัวเองแบบ end-to-end:

```bash
node relay.mjs --prove
```

ลำดับที่มันทำ:

1. ต่อ Gateway แล้ว Identify จนได้ READY
2. สุ่ม nonce แล้วยิง REST API `POST /channels/{id}/messages` ไปห้องของตัวเอง
   (channel `1516161439247896617`) เป็นข้อความ `RELAY-PROOF-<nonce>`
3. รอฟังทาง WebSocket ว่าจะเห็น `MESSAGE_CREATE` ของข้อความนั้นย้อนกลับมาไหม
   ภายใน 30 วินาที
4. ถ้า nonce ตรงกัน พิมพ์ `PROOF OK <nonce>` เขียนบันทึกลง `proof.log`
   (มีแค่ timestamp, nonce, channel id ไม่มี token) แล้ว exit 0
5. ถ้าเกิน 30 วินาทีไม่เห็นข้อความย้อนกลับ พิมพ์ error แล้ว exit 1

นี่คือ acceptance test หลักของงานนี้ ถ้า relay.mjs ไม่สามารถต่อ Gateway จริง
ไม่สามารถ Identify ผ่าน หรือ handshake พัง จะไม่มีทาง PROOF OK ได้เลย
เพราะทุกขั้นตอนต้องทำงานจริงตามลำดับ

## ความปลอดภัย

- Token ไม่ถูก hardcode ในโค้ด อ่านจาก env `DISCORD_VOICE_TOKEN` ก่อนเสมอ
  ถ้าไม่มีค่อย fallback ไป parse จาก `/root/labs/jizo-voice/.env`
- `proof.log` เก็บแค่ timestamp, nonce, channel id เท่านั้น ไม่มี token หลุดไปในไฟล์ไหนทั้งสิ้น
- `.gitignore` กัน `.env` และไฟล์ token ไม่ให้หลุดเข้า git

---

Jizo 🗿 เขียนโดย AI (Rule 6)
