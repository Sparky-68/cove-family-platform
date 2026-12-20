import type { Chat, Message } from "./messenger";
export const portraits: Record<string, string> = {
  Mom: "65",
  Dad: "75",
  Emma: "25",
  Jake: "52",
  Sophie: "44",
  Alex: "32",
  Aunt: "68",
  Ben: "11",
};
const m = (from: string, text: string, time: string): Message => ({
  from,
  text,
  time,
  id: from + time,
});
const family = ["Mom", "Dad", "Emma", "Jake", "Alex", "Sophie"];
export const sample: Chat[] = [
  {
    name: "Family",
    id: "family",
    group: true,
    avatar: "family",
    people: family,
    unread: 0,
    messages: [
      m("Mom", "Morning! ☀️ Still on for the beach this weekend?", "9:24 AM"),
      m(
        "You",
        "Definitely! I can bring the cooler and some snacks 🙌",
        "9:27 AM",
      ),
      {
        ...m("Emma", "How about this spot? 😍", "9:32 AM"),
        pic: "/coast.jpg",
        heart: true,
      },
      m("Dad", "Looks perfect. I’ll bring the umbrellas!", "9:36 AM"),
      m("You", "Can’t wait! See you all there ❤️", "9:41 AM"),
    ],
  },
  ...[
    ["Mom", "Don’t forget to call Grandma ❤️", "9:15 AM", 2],
    ["Jake", "Are you free later today?", "8:42 AM", 1],
    ["Emma", "Sent a photo", "Yesterday", 0],
    ["Siblings", "Jake: Haha that’s so good 😂", "Yesterday", 0],
    ["Dad", "Sounds good, thanks!", "Mon", 0],
    ["Sophie", "Let’s do Sunday then!", "Sun", 0],
    ["Aunt Lily", "Miss you all 💛", "Fri", 0],
  ].map(([name, text, t, n]) => ({
    name: String(name),
    id: String(name),
    unread: Number(n),
    group: name === "Siblings",
    people: name === "Siblings" ? family.slice(2) : [String(name), "Alex"],
    messages: [
      {
        ...m(
          name === "Siblings" ? "Jake" : String(name),
          String(text),
          String(t),
        ),
        pic: name === "Emma" ? "/coast.jpg" : undefined,
      },
    ],
  })),
];
