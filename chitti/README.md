# Chitti

> **Chitti is a companion and reminder, not a nurse or a medical device.** It can mishear, be wrong, or stop working. It can't check on someone, measure anything or call for help. Someone must still be responsible for the person's care and medicines.

A talking home-care robot, built in stages. Today Chitti is a voice, a face and a simulated body on your screen. The simulated body has the same 17 joints as the robot it is meant to become, so its movements can be reused on real servos.

This is separate from the café software in the rest of this repository.

## Run it

You need [Node.js](https://nodejs.org) 22.13 or newer.

```bash
cd chitti
npm install
npm start        # then open http://localhost:4000 in Chrome or Edge
```

Press **Talk** and speak, or type. Open **Body** to try each movement and watch the joint angles.

### Connect the AI brain

Without this, Chitti only knows a few built-in replies. Sign in or set a key in the terminal, then start Chitti from that same terminal:

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
npm start
```

To set a key: `export ANTHROPIC_API_KEY=...` on macOS or Linux, `$env:ANTHROPIC_API_KEY="..."` in Windows PowerShell. Never put the key in a file in this repository.

Use of the Claude API is billed to your account. The default model is `claude-opus-5-6`, which requires 30-day data retention; set `CHITTI_MODEL` to use another. If the model declines a question, the API automatically tries a suitable fallback model.

### Chitti's mind

Chitti has a character, moods that carry over between conversations, and a memory. It remembers things like names, stories and favourites, and brings them up later. All of this needs the AI brain.

Open **Mind** to see its mood and memories, and to remove a memory. You can also ask Chitti to forget something. Tell the person that their family can read this list.

The emotions are simulated. They shape what Chitti says and how it looks, but it does not feel things as a person does, and it is told to say so if asked.

### Home care

- **Medicines:** open **Medicines**, then **Edit**, and copy each one from the prescription. Chitti speaks up when a dose is due and asks again every 10 minutes until someone presses **Taken**. After 2 hours it stops asking, marks the dose as missed, and says to check with a doctor or pharmacist before taking it late.
- **Get help:** this button, or words like "chest pain" or "I fell", opens a screen with the emergency number (112, India's, unless you change it) and your family contact. Chitti can't place the call. On a computer you dial from your own phone.
- **Language:** pick one under **Language** and Chitti remembers it. Buttons, reminders, the help screen and built-in replies are in English or Malayalam (`public/strings.js`). Have a Malayalam speaker check the wording. Other languages work for conversation, with English buttons and reminders.
- **Reminders need** the computer awake, Chitti open in the browser, and the sound on. Click the page once after opening it, because browsers block speech until you do. Keep a second reminder, such as a phone alarm, for important medicines.
- **Privacy:** medicines and contacts are saved in `data/care.json` on this computer. With the AI brain connected, the medicine list and everything said to Chitti go to the Claude API, along with what Chitti calls the person and what it remembers. Memories are saved in `data/mind.json`. Contacts don't.

### Good to know

- Chrome and Edge normally send microphone audio to their own online speech service to turn it into text.
- For the most human voice, use **Microsoft Edge**: its "Natural" voices are free and need the internet, which means replies are sent to Microsoft to be spoken. Chitti picks the best voice it finds, and you can choose another under **Voice**.
- If your browser has no voice for a language, the reply appears as text only.
- Reloading the page starts a new conversation. Chitti keeps its memories, but not every word.
- Only this computer can open Chitti. Don't put it on the internet as it is: it has no login, and anyone who found it could spend your API credit.

## How it fits together

| File | Job |
| --- | --- |
| `src/brain.js` | Personality and the call to Claude. Each reply is words, an emotion and a movement. |
| `public/strings.js` | Everything Chitti shows or says by itself, in each language. |
| `src/mind.js` | Moods and memories. |
| `src/care.js` | The medicine list, and which doses are due, taken or missed. |
| `public/care-screen.js` | Medicine list, reminders and the help screen. |
| `public/urgent.js` | Phrases that open the help screen at once. |
| `src/offline.js` | Built-in replies for when there is no key. |
| `public/motions.js` | The 17 joints, their limits, and every movement. |
| `public/robot.js` | Draws the face and body. |
| `public/voice.js` | Picks the most human-sounding voice. |
| `public/app.js` | Listening, speaking and the buttons. |

`npm test` checks, among other things, that no movement passes a joint's limit or 240° per second. It does **not** check balance, servo strength or parts colliding: those need the real robot.

To add a movement, add an entry to `MOTIONS` in `public/motions.js`. The AI and the Body panel pick it up by themselves.

## The road to a walking Chitti

Buy one stage at a time. Prices are rough guesses, so check them before ordering.

| Stage | What you build | Main parts | Rough cost |
| --- | --- | --- | --- |
| 1. Software (done) | Voice, face, simulated body | Your computer | ₹0 |
| 2. First servo | One servo follows Chitti's head on screen | ESP32, 1 MG90S servo, 5 V supply | ₹900 |
| 3. Upper body | Real head and arms, 7 servos | 6 more MG90S, PCA9685 servo board, 5 V 5 A supply, printed parts | ₹2,500 |
| 4. Legs | Standing, squatting, then stepping, 10 servos | 10 MG996R-class metal-gear servos, 6 V high-current supply, MPU6050 balance sensor, printed parts | ₹5,500 |
| 5. Untethered | Runs on a battery | 2S battery with protection, matching charger, high-current voltage regulator, fuse, switch | ₹2,500 |

That is about ₹9,000 up to a robot powered from the wall, and a little over ₹10,000 with the battery. Your computer stays the brain and talks to the ESP32 over Wi-Fi. Walking is the hard part: cheap servos are weak and imprecise, so expect slow, careful steps and a lot of tuning.

A small robot like this can talk, remind and gesture. It must never lift or support a person, or handle their medicines.

Safety:

- Never power servos from the ESP32's own pins. Give them a separate supply, and connect the grounds together.
- Test one servo at a time, with nothing attached to it, before fitting it to the robot.
- Leave the battery until last. Lithium batteries can catch fire if shorted, crushed or charged with the wrong charger. If you are new to them, have someone experienced check your wiring.
