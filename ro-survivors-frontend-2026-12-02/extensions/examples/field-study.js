// Opt in by importing fieldStudy in ../local.js. Reuses an existing sheet.
export const fieldStudy = {
  id: "field-study",
  apiVersion: 1,
  monsters: [
    { id: "study_blob", sprite: "poring", name: "Study Blob", level: 1, hp: 30,
      speed: 70, damage: 3, exp: 1, radius: 14 },
  ],
  translations: { "zh-TW": { "Study Blob": "觀察用果凍" } },
  gearSources: { study_blob: "poring" },
  soloWaves: [{ stage: "prontera", wave: 0, monster: "study_blob" }],
  hooks: {
    battle({ stage, stats, party }) {
      if (party || stage !== "prontera") return;
      const counter = document.createElement("output");
      counter.id = "field-study";
      counter.style.cssText = "position:fixed;left:1em;bottom:1em;color:white;background:#222b;pointer-events:none;z-index:10";
      const update = () => { counter.textContent = `擊倒 ${stats().kills}`; };
      document.body.append(counter);
      update();
      const timer = setInterval(update, 500);
      return () => {
        clearInterval(timer);
        counter.remove();
      };
    },
  },
};
