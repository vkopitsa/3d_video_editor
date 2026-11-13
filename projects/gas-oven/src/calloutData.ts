/** Part callouts: what each part is, how it works and why a gas oven needs it. Times are in seconds. */
export type Callout = {
  part: string;
  title: string;
  from: number;
  to: number;
  how: string;
  why: string;
  /** World position the arrow points at (stage coordinates), or a moving object to follow. */
  /** Camera field of view for the close-up (smaller = closer). */
  fov: number;
  /** Parts shown at half strength for context while this one is explained. */
  ctx: string[];
  at: [number, number, number] | { follow: "turkey" | "pie-a" | "pie-b"; off: [number, number, number] };
};

const c = (part: string, title: string, from: number, to: number, at: Callout["at"], how: string, why: string): Callout => ({ part, title, from, to, at, how, why, fov: 20, ctx: [] });

const raw: Callout[] = [
  // --- outside (door closed) ---
  c("oven-body", "Oven body", 31, 36, [0.4, -0.1, 0.38], "A stainless-steel shell with a black glass front and thick insulation around the cavity.", "Keeps the heat inside, saves gas and keeps the sides safe to touch."),
  c("oven-door", "Oven door", 36, 41, [0, -0.25, 0.38], "A black glass door that hinges at the bottom and drops flat to form a shelf.", "Seals the cavity while baking and gives you a place to rest hot trays."),
  c("door-glass", "Door window", 41, 46, [0, -0.05, 0.38], "Three panes of tempered glass with air gaps between them.", "You see the food, while the outer pane stays warm, not burning hot."),
  c("door-handle", "Door handle", 46, 51, [0, 0.2, 0.44], "A stainless bar on standoffs, away from the hot glass.", "Lets you open the door safely without touching the hot front."),
  c("control-knobs", "Control knobs", 51, 56, [0.3, 0.31, 0.41], "Push and turn: the knob opens the gas valve and fires the electric spark. Hold it in a few seconds.", "Holding lets the flame-failure sensor heat up. Release too early and the gas shuts off again."),
  c("thermostat-gauge", "Digital display", 56, 61, [0, 0.31, 0.39], "An electronic board shows the clock, then the real oven temperature, with touch keys for the timer.", "You see exactly when preheating is done, and the timer can switch the oven off for you."),
  // --- gas path (door open) ---
  c("gas-valve", "Gas shut-off valve", 62, 67, [0.62, 0.05, -0.56], "A quarter-turn lever: handle in line with the pipe means open.", "A manual shut-off for installation, service and emergencies."),
  c("gas-pipe", "Gas supply pipe", 67, 72, [0.62, -0.25, -0.56], "A rigid pipe carries natural gas from the wall to the back of the oven.", "Gas is the only fuel and heat source: no gas, no baking."),
  c("gas-regulator", "Gas regulator", 72, 77, [0.5, -0.42, -0.5], "Reduces the line pressure to a low, steady level with a spring and diaphragm.", "A constant pressure gives a constant flame size, and too much pressure is dangerous."),
  c("oven-burner", "Oven burner tube", 77, 82, [0, -0.29, 0.1], "A hollow steel tube with rows of small ports. Gas mixes with air as it flows through.", "Spreads the fuel into many small flames for even heat from below."),
  c("igniter", "Electronic igniter", 82, 87, [-0.2, -0.24, 0.04], "A ceramic spark electrode clicks (or a hot-surface element glows) when you turn the knob.", "Lights the gas within a second, so no pilot flame burns all day and unburned gas can't build up."),
  c("burner-flame", "Burner flame", 87, 92, [0, -0.24, 0.1], "Gas and air burn blue: methane plus oxygen gives heat, CO2 and water vapor.", "Blue means clean burning. The water vapor is why gas ovens stay slightly humid."),
  c("burner-baffle", "Baffle plate", 92, 97, [0.15, -0.19, -0.2], "A slotted steel plate above the burner. Hot air rises through the slots.", "Spreads the heat evenly and keeps drips off the flame."),
  c("thermocouple", "Flame-failure safety", 97, 102, [0.27, -0.22, 0.1], "A metal tip sits in the flame and makes a tiny voltage that holds the safety valve open. Every burner has one.", "If the flame blows out, the voltage drops and the valve shuts the gas within seconds."),
  // --- inside the cavity ---
  c("oven-cavity", "Oven cavity", 102, 107, [-0.29, -0.05, 0.0], "A box of enamel-coated steel with smooth walls that reflect the heat.", "Holds hot, moist air around the food and wipes clean easily."),
  c("oven-rack-lower", "Lower rack", 107, 112, [0, -0.1, 0.32], "A wire rack that slides on side rails.", "The low position suits big roasts like a turkey and browns the bottom. The rack can move between levels on the side rails. Why: heat is strongest at the bottom near the burner and gentler near the top, so the level sets how fast the food browns. Low level: big roasts and turkey, crisp bottoms. Middle level: most dishes, trays and casseroles, for even heat. Top level: pies, bread and finishing a golden top. Keep a gap above the food so it can brown evenly, and slide racks only when the oven is cool or with mitts."),
  c("oven-rack-upper", "Upper rack", 112, 117, [0, 0.07, 0.32], "A second rack closer to the top, where the hot air collects.", "Pies and bread get gentle top browning here."),
  c("thermostat-sensor", "Temperature probe", 117, 122, [0.2, 0.13, -0.27], "An electronic probe reports the cavity temperature to the control board, which compares it with the set value (green mark). Too cold: the valve opens and the flame grows. Too hot: the valve closes down and the flame shrinks.", "Holds the set heat within a few degrees and cuts the gas if the oven overheats."),
  c("oven-light", "Oven lamp", 122, 127, [0, 0.14, -0.25], "A heat-proof bulb behind a glass cover, switched on when the door opens.", "You can see the food without opening the door."),
  c("flue-vent", "Flue vent", 127, 132, [0, 0.5, -0.3], "Slots at the rear of the cooktop let the exhaust gases out.", "Burning gas makes CO2 and steam. The vent lets them out and lets fresh air in for the flame."),
  c("door-seal", "Door gasket", 132, 137, [-0.31, -0.05, 0.34], "A soft heat-proof seal around the opening that the door presses against.", "Stops hot air leaking, so the temperature stays steady and gas isn't wasted."),
  c("storage-drawer", "Storage drawer", 137, 142, [0, -0.395, 0.4], "A pull-out drawer under the cavity.", "Stores pans and trays (some models use it as a warming drawer)."),
  // --- loading the food ---
  c("oven-gloves", "Oven gloves", 142, 147, { follow: "turkey", off: [0, 0.14, 0.12] }, "Thick quilted mitts: layers of insulating fabric and silicone slow the heat, so you can hold a pan at 190 C.", "The pan is as hot as the oven. Bare hands burn in a second, so always wear dry gloves. Wet cloth conducts heat and burns."),
  c("roasting-pan", "Roasting pan", 147, 152, { follow: "turkey", off: [0, 0.26, 0] }, "A heavy metal pan with low sides and a rack or vegetables under the bird.", "Catches the drippings for gravy and lets hot air reach the whole bird."),
  c("turkey", "Turkey", 152, 157, { follow: "turkey", off: [0, 0.3, 0] }, "Roasts at about 190 C (375 F) on the lower rack.", "Gas heat is moist, so the skin crisps while the meat stays juicy."),
  c("meat-thermometer", "Meat thermometer", 157, 162, { follow: "turkey", off: [0, 0.42, 0] }, "A probe in the thickest part reads the inside temperature.", "The turkey is safe at 74 C (165 F). It is the only reliable test for doneness."),
  // --- roasting (door closed) ---
  c("cooktop", "Cooktop", 165, 170, [0, 0.47, 0.28], "A stainless top with four sealed burners and a glass lid that folds down when not in use.", "Never close the lid on hot burners: the glass can crack. Many lids cut the gas when closed."),
  c("stove-burners", "Stovetop burners", 170, 175, [-0.19, 0.5, 0.17], "Four sizes, from a small simmer burner to a triple-crown wok burner. Size sets power: a bigger burner has more ports, burns more gas and heats a wide pot evenly, while a small one gives a gentle flame for sauces. Match the burner to the pot: small for a sauce pan or melting chocolate, medium for a frying pan or a pot of vegetables, large or wok for boiling a big stockpot or stir-frying. The flame should not reach past the pot's bottom. Each has a spark electrode and a safety pin.", "Fast, visible heat, and the gas stops by itself if a pot boils over and kills the flame."),
  c("stove-grates", "Stovetop grates", 175, 180, [0.19, 0.55, 0.17], "Two heavy cast-iron grates, each covering two burners.", "Hold pots steady at the right height above the flame. Why the flame is blue: gas mixes with plenty of air and burns completely, so the excited molecules (CH and C2) glow blue and almost no soot forms. A yellow, flickering flame means too little air: glowing soot, less heat and black marks on pots."),
  c("gravy-pot", "Gravy pot", 180, 190, [0.19, 0.7, -0.15], "The flame heats the steel base by conduction. Warm liquid is lighter and rises, cooler liquid sinks, so the gravy circulates (convection). Near 100 C bubbles of vapor form: a gentle simmer. Starch granules swell and burst, thickening the gravy.", "Gravy and sauces cook on the stovetop while the oven roasts. Low heat avoids scorching and keeps fat and water blended."),
  // --- pies ---
  c("pie-a", "Pumpkin pie", 193, 198, { follow: "pie-a", off: [0, 0.18, 0] }, "Slides onto the upper rack, where the heat is gentler.", "Bakes the filling through and gives the crust a golden top."),
  c("pie-b", "Second pie", 198, 203, { follow: "pie-b", off: [0, 0.18, 0] }, "Both pies share the rack while the turkey keeps roasting below.", "One oven cooks the whole dinner at once."),
  c("range-hood", "Range hood", 204, 209, [0, 1.2, -0.35], "A fan and filter above the cooktop pull air up and out.", "Removes steam, grease and combustion gases from the kitchen."),
  c("counter-left", "Counter beside the oven", 209, 214, [-0.8, 0.5, 0.1], "A heat-resistant worktop next to the cooktop.", "A landing space for hot trays and pots."),
  c("control-panel", "Control panel", 214, 219, [0, 0.31, 0.41], "Six knobs, a display and two lights: red means the burner is heating, yellow means the oven is on.", "The electronics sit behind cool steel. Child lock and auto shut-off add safety old ovens lack."),
  c("convection-fan", "Convection fan", 224, 230, [0, 0.03, -0.28], "A fan on the back wall, with a ring heater around it, blows the hot air around the cavity.", "Moving air removes the cold layer around the food, so it browns evenly on every rack and cooks faster at a lower temperature."),
  c("turkey", "Turkey chemistry", 232, 238, { follow: "turkey", off: [0, 0.3, 0] }, "Heat unwinds the meat proteins and they set, squeezing out water as steam. Sugars and amino acids in the skin react (the Maillard reaction) and turn it golden brown. Fat melts and drips into the pan.", "This is why the turkey changes from pale and raw to firm, browned and fragrant."),
  c("pie-a", "Pie chemistry", 238, 243, { follow: "pie-a", off: [0, 0.18, 0] }, "Starch in the filling swells and thickens, egg proteins set into a soft custard, sugar caramelizes and the spices release aroma.", "Water boils off, so the filling bubbles, then sets and the crust browns."),
  // --- shutting down ---
  c("control-knobs", "Turn it off", 247, 252, [0.3, 0.31, 0.41], "Turning the knob to OFF closes the valve, the gas stops and the flame dies.", "A gas oven cools quickly once the fuel is cut."),
  // --- Thanksgiving table ---
  c("dinner-plates", "Dinner plates", 258, 262, [1.65, 0.38, 0.12], "Set for the whole family.", "Thanksgiving is about sharing the meal."),
  c("cranberry-bowl", "Cranberry sauce", 262, 266, [1.55, 0.42, 0.42], "Simmered on the stovetop, then chilled.", "The tart red side that goes with the turkey."),
  c("cornucopia", "Cornucopia", 266, 270, [2.52, 0.45, 0.45], "The 'horn of plenty', overflowing with fruit.", "A harvest symbol of abundance."),
  c("candles", "Candles", 270, 274, [1.75, 0.55, 0.8], "A warm light for the table.", "Sets the mood for the evening feast."),
  c("pumpkin-table", "Table pumpkin", 274, 278, [2.9, 0.5, 0.6], "A pumpkin used as decoration.", "The same fruit that goes into the pies."),
  // --- finale ---
  c("autumn-wreath", "Autumn wreath", 281, 285, [0, 1.3, -0.58], "Dried leaves and berries on a ring.", "Welcomes guests to the harvest holiday."),
  c("leaf-garland", "Pennant garland", 285, 289, [-1.0, 2.15, -0.56], "Felt pennants in autumn colors.", "Fills the wall with harvest colors."),
  c("fairy-lights", "Fairy lights", 289, 293, [-1.0, 2.7, -0.56], "A string of small warm lights.", "Makes the kitchen glow in the evening."),
  c("indian-corn", "Indian corn", 293, 297, [-0.75, 0.55, 0.22], "Dried corn with multicolored kernels.", "A traditional symbol of the harvest."),
  c("falling-leaves", "Falling leaves", 297, 300, [1.0, 1.5, 1.2], "Leaves drift down in autumn colors. Happy Thanksgiving!", "The season that gives Thanksgiving its name and mood."),
];

/** Close-up framing per part: where the camera looks, how tight it is, and which parts stay visible for context. */
const FRAME: Record<string, { at?: Callout["at"]; fov: number; ctx?: string[] }> = {
  "oven-body": { at: [0, 0, 0.2], fov: 34 },
  "oven-door": { at: [0, -0.03, 0.36], fov: 30 },
  "door-glass": { at: [0, -0.05, 0.38], fov: 24 },
  "door-handle": { at: [0, 0.2, 0.43], fov: 20 },
  "control-knobs": { at: [0.2, 0.31, 0.4], fov: 20 },
  "thermostat-gauge": { at: [0, 0.31, 0.38], fov: 14 },
  "gas-valve": { at: [0.62, 0.02, -0.56], fov: 16, ctx: ["gas-pipe"] },
  "gas-pipe": { at: [0.45, -0.2, -0.5], fov: 30, ctx: ["gas-valve", "gas-regulator"] },
  "gas-regulator": { at: [0.5, -0.42, -0.5], fov: 14, ctx: ["gas-pipe"] },
  "oven-burner": { at: [0, -0.29, 0.03], fov: 20, ctx: ["oven-cavity"] },
  "igniter": { at: [-0.2, -0.27, 0.04], fov: 12, ctx: ["oven-burner"] },
  "burner-flame": { at: [0, -0.25, 0.05], fov: 18, ctx: ["oven-burner"] },
  "burner-baffle": { at: [0, -0.2, 0], fov: 20, ctx: ["oven-burner", "burner-flame"] },
  "thermocouple": { at: [0.27, -0.26, 0.05], fov: 13, ctx: ["oven-burner", "burner-flame"] },
  "oven-cavity": { at: [0, -0.09, 0.05], fov: 28 },
  "oven-rack-lower": { at: [0, -0.1, 0.05], fov: 24, ctx: ["oven-cavity"] },
  "oven-rack-upper": { at: [0, 0.07, 0.05], fov: 24, ctx: ["oven-cavity"] },
  "convection-fan": { at: [0, 0.03, -0.28], fov: 22, ctx: ["oven-cavity"] },
  "thermostat-sensor": { at: [0.22, 0.12, -0.27], fov: 14, ctx: ["oven-cavity"] },
  "oven-light": { at: [0, 0.12, -0.25], fov: 15, ctx: ["oven-cavity"] },
  "flue-vent": { at: [0, 0.47, -0.3], fov: 14, ctx: ["cooktop"] },
  "door-seal": { at: [0, -0.09, 0.34], fov: 26 },
  "storage-drawer": { at: [0, -0.395, 0.38], fov: 22, ctx: ["oven-body"] },
  "oven-gloves": { at: { follow: "turkey", off: [0, 0.1, 0.1] }, fov: 26, ctx: ["roasting-pan"] },
  "roasting-pan": { at: { follow: "turkey", off: [0, 0.05, 0] }, fov: 22, ctx: ["turkey"] },
  "turkey": { at: { follow: "turkey", off: [0, 0.12, 0] }, fov: 20, ctx: ["roasting-pan"] },
  "meat-thermometer": { at: { follow: "turkey", off: [0, 0.25, 0] }, fov: 14, ctx: ["turkey"] },
  "cooktop": { at: [0, 0.47, 0.05], fov: 26 },
  "stove-burners": { at: [0, 0.48, 0.05], fov: 22, ctx: ["cooktop"] },
  "stove-grates": { at: [0, 0.52, 0.05], fov: 22, ctx: ["stove-burners", "cooktop"] },
  "gravy-pot": { at: [0.27, 0.55, -0.15], fov: 12, ctx: ["stove-burners", "stove-grates"] },
  "pie-a": { at: { follow: "pie-a", off: [0, 0.03, 0] }, fov: 16, ctx: ["oven-rack-upper"] },
  "pie-b": { at: { follow: "pie-b", off: [0, 0.03, 0] }, fov: 16, ctx: ["pie-a", "oven-rack-upper"] },
  "range-hood": { at: [0, 1.4, -0.4], fov: 30 },
  "counter-left": { at: [-0.9, 0.4, 0.1], fov: 34 },
  "control-panel": { at: [0, 0.31, 0.4], fov: 24 },
  "dinner-plates": { at: [1.9, 0.36, 0.1], fov: 22 },
  "cranberry-bowl": { at: [1.55, 0.35, 0.42], fov: 14 },
  "cornucopia": { at: [2.52, 0.4, 0.45], fov: 14 },
  "candles": { at: [2.05, 0.45, 0.8], fov: 24 },
  "pumpkin-table": { at: [2.9, 0.42, 0.6], fov: 16 },
  "autumn-wreath": { at: [0, 1.0, -0.58], fov: 20 },
  "leaf-garland": { at: [-0.8, 2.0, -0.56], fov: 34 },
  "fairy-lights": { at: [-0.4, 2.5, -0.56], fov: 36 },
  "indian-corn": { at: [-0.75, 0.5, 0.22], fov: 16 },
  "falling-leaves": { at: [0.5, 1.2, 1.0], fov: 44 },
};

export const callouts: Callout[] = raw.map((k) => {
  const f = FRAME[k.part];
  return f ? { ...k, at: f.at ?? k.at, fov: f.fov, ctx: f.ctx ?? [] } : k;
});
