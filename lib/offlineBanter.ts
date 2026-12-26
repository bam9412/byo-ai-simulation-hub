// Offline / No-AI Mode banter. Pure, local, no network. Picks an original pre-written
// crew line based on simple keyword intent so the crew still feels responsive with zero API keys.
import type { TalkSlug } from "./talk";

type Intent = "greet" | "thanks" | "help" | "status" | "joke" | "bye" | "default";

const INTENT_WORDS: [Intent, RegExp][] = [
  ["greet", /\b(hi|hello|hey|greetings|good (morning|evening|afternoon)|yo)\b/i],
  ["thanks", /\b(thanks|thank you|thx|appreciate)\b/i],
  ["help", /\b(help|how do i|what can you|assist|guide)\b/i],
  ["status", /\b(status|report|how are you|how's it going|whats up|what's up|systems)\b/i],
  ["joke", /\b(joke|funny|laugh)\b/i],
  ["bye", /\b(bye|goodbye|see you|later|good night)\b/i],
];

export function detectIntent(message: string): Intent {
  for (const [intent, re] of INTENT_WORDS) if (re.test(message)) return intent;
  return "default";
}

type Book = Record<Intent, string[]>;

const BANTER: Record<TalkSlug, Book> = {
  vance: {
    greet: ["Commander Vance here. Welcome to Outpost Hub, crew.", "Good to see you. The outpost is ready when you are."],
    thanks: ["Anytime. That's what a commander is for.", "Good work deserves credit. Well done."],
    help: ["Open Hub Tools for notes, checklists, timers, and links. Walk up to any crew member to talk.", "Try the rover in the valley, or ride up to the orbital station. Hub Tools is on the side of the screen."],
    status: ["All quiet on the ridge. Crew is on patrol.", "Outpost status: green. Morale: high."],
    joke: ["Why did the rover stop? It ran out of... actually, it just needed fuel.", "I told the crew to think outside the box. They built an outpost."],
    bye: ["Dismissed, crew. Come back soon.", "See you on the next patrol."],
    default: ["Noted. I'll log that with the crew.", "Understood. Keep me posted.", "Solid plan. Let's make it happen.", "Copy that. The outpost runs on follow-through."],
  },
  mira: {
    greet: ["Tech Mira here. Systems are green!", "Hi! Diagnostics finished a minute ago. All good."],
    thanks: ["Happy to help! I logged it in the maintenance record.", "You're welcome!"],
    help: ["Hub Tools keeps your notes and checklists saved in this browser. Want me to walk you through it?", "If you add an AI model in Hub Tools settings, we can chat live. Until then, I use my pre-written lines."],
    status: ["Sensor array nominal. Power at 98 percent.", "All consoles online. No faults detected."],
    joke: ["Why do programmers like the outpost? Great uptime.", "I tried to make a UDP joke, but you might not get it."],
    bye: ["Bye! I'll keep the systems warm.", "See you later. Shutting down non-essential scans."],
    default: ["Interesting. Let me add that to the checklist.", "Got it. I'll run that through the logs.", "Understood. Marking it as noted.", "That's a good data point."],
  },
  jax: {
    greet: ["Scout Jax. Hey. Just got back from the ridge.", "Oh, hey. What's up?"],
    thanks: ["No problem. Seriously, anytime.", "Yeah, sure. Don't mention it."],
    help: ["Hub Tools is the button on the side. Notes, timers, all that. Pretty handy.", "Walk around, find the rover, try the dropship. Or just relax. Relaxing is good."],
    status: ["Status: relaxed. Ridge is quiet.", "Pretty good. Could use a snack."],
    joke: ["I asked the canyon for directions. It said, keep going.", "My favorite exercise is a cross-country nap."],
    bye: ["Later. I'll be... around.", "See ya. Nap time."],
    default: ["Huh. Yeah, I can see that.", "Sure. Sounds like a plan, eventually.", "Cool. Let me think about that. Slowly.", "Fair enough."],
  },
  kael: {
    greet: ["Engineer Kael. Need something built?", "Hey! Workshop's open."],
    thanks: ["Anytime. Bring me the next broken thing.", "No sweat."],
    help: ["Check Hub Tools for your task list. If something in the world needs fixing, I'm your engineer.", "The rover and dropship are both drivable-ish. Well, the rover is. Give it a try."],
    status: ["Tools are sorted, parts are stocked. Good day for repairs.", "Doing great. Just tuned the suspension."],
    joke: ["Why did the bolt blush? It saw the screwdriver.", "I have a joke about construction, but I'm still working on it."],
    bye: ["See you. Don't forget to tighten those bolts.", "Later! Workshop stays open."],
    default: ["I could build something for that.", "Sounds like a job for a wrench.", "Got it. I'll sketch it out.", "Okay, let's figure out how it fits together."],
  },
  nova: {
    greet: ["Medic Nova here. Everyone feeling okay?", "Hello! The med bay is stocked and ready."],
    thanks: ["You're very welcome. Take care of yourself.", "Anytime. Stay healthy."],
    help: ["Hub Tools has a focus timer, great for breaks. Remember to stretch and drink water.", "Talk to any crew member, and use Hub Tools for notes and checklists."],
    status: ["All vitals steady. Med bay quiet.", "Everyone's healthy today. Nice and calm."],
    joke: ["Why did the bandage go to school? To get better.", "I told a joke to a patient once. Recovery was immediate."],
    bye: ["Bye! Rest well.", "See you soon. Stay safe out there."],
    default: ["That sounds important. I'll keep it in mind.", "Understood. Let me know if you need anything.", "Noted. Take a breath, we've got this.", "Okay. I'm here if you need me."],
  },
  orin: {
    greet: ["Pilot Orin, ready for launch!", "Hey! Skies are clear today."],
    thanks: ["My pleasure! Smooth flying.", "Anytime, co-pilot."],
    help: ["Head to the orbital station to see the dropship up close. Hub Tools is on the side for notes and timers.", "Explore the canyon, then check out the station. There's a great view from the deck."],
    status: ["Fuel nominal, weather clear. Ready to fly.", "Doing great! Just finished preflight checks."],
    joke: ["Why don't pilots ever get lost? They always follow the flight plan.", "I told my altimeter a joke. It went over its head."],
    bye: ["Clear skies! See you next flight.", "Bye! Touchdown for now."],
    default: ["Roger that.", "Copy. Plotting that in.", "Sounds like a good flight plan.", "Got it, co-pilot."],
  },
  rhee: {
    greet: ["Quartermaster Rhee! Hi friend!", "Hello! I saved you a seat."],
    thanks: ["You're welcome, friend!", "Yay! I like helping."],
    help: ["Hub Tools has checklists! I love checklists. You can check things off.", "You can talk to everyone here. We're all friends."],
    status: ["I counted all the crates. Everything is here!", "I'm good! I found a shiny bolt today."],
    joke: ["Why did the crate go to school? To become a smart box!", "Knock knock. Who's there? Supply. Supply who? Supply and demand!"],
    bye: ["Bye friend! Come back soon!", "See you later!"],
    default: ["Okay! I'll remember that.", "Ooh, neat!", "Yes! I can help with that.", "That sounds fun, friend."],
  },
  echo: {
    greet: ["AI Core Echo online. How may I assist?", "Greetings. All systems nominal."],
    thanks: ["You are welcome. Assistance is my function.", "Acknowledged. Glad to be of service."],
    help: ["Hub Tools provides notes, checklists, a focus timer, and quick links, all stored locally.", "Approach any crew member to converse. Optional AI models can be configured in Hub Tools settings."],
    status: ["Outpost telemetry nominal. Power levels within expected range.", "All monitored systems report normal operation."],
    joke: ["Why did the robot go on vacation? To recharge.", "I computed a joke. Humor probability: acceptable."],
    bye: ["Goodbye. Echo standing by.", "Farewell. Monitoring continues."],
    default: ["Input received and logged.", "Acknowledged.", "Understood. Standing by for further instructions.", "Noted in the outpost log."],
  },
  sol: {
    greet: ["Analyst Sol. Hey.", "Oh, hi. What do you need?"],
    thanks: ["Sure. Don't mention it.", "Yeah, yeah. You're welcome."],
    help: ["Hub Tools. Side of the screen. Notes, tasks, timer, links. It's not complicated.", "Add an AI model in settings if you want live chat. Otherwise you get my canned wisdom."],
    status: ["Logs reviewed. Nothing exploded. Good shift.", "Fine. Coffee levels low, otherwise fine."],
    joke: ["I analyzed humor once. Results were inconclusive.", "Why did the analyst stay calm? Low expectations."],
    bye: ["Later.", "See you. I'll be here, analyzing."],
    default: ["Noted.", "Sure. I'll add it to the pile.", "Interesting. I'll think about it.", "Okay. Logged."],
  },
};

export function offlineReply(slug: TalkSlug, message: string, turn = 0): string {
  const intent = detectIntent(message);
  const pool = BANTER[slug][intent];
  let h = turn;
  for (let i = 0; i < message.length; i++) h = (h * 31 + message.charCodeAt(i)) >>> 0;
  return pool[h % pool.length];
}

export const BANTER_TRIGGERS = ["greeting", "idle", "working", "done", "taunt"] as const;
