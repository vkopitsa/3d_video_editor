/** Part callouts: what each part is, how it works and why a gas oven needs it. Times are in seconds. */
export type Callout = {
  part: string;
  title: string;
  from: number;
  to: number;
  how: string;
  why: string;
  /** World position the arrow points at (stage coordinates), or a moving object to follow. */
  at: [number, number, number] | { follow: "turkey" | "pie-a" | "pie-b"; off: [number, number, number] };
};

const c = (part: string, title: string, from: number, to: number, at: Callout["at"], how: string, why: string): Callout => ({ part, title, from, to, at, how, why });

export const callouts: Callout[] = [
  // --- outside (door closed) ---
  c("oven-body", "Oven body", 31, 36, [0.4, -0.1, 0.38], "A double-wall steel shell with insulation packed around the cavity.", "Keeps the heat inside, saves gas and keeps the outside safe to touch."),
  c("oven-door", "Oven door", 36, 41, [0, -0.25, 0.38], "Hinges at the bottom and drops flat to form a shelf.", "Seals the cavity while baking and gives you a place to rest hot trays."),
  c("door-glass", "Door window", 41, 46, [0, -0.05, 0.38], "Double-pane tempered glass that can take the heat.", "Lets you check the food without opening the door and losing heat."),
  c("door-handle", "Door handle", 46, 51, [0, 0.2, 0.44], "A bar mounted away from the hot steel so it stays cool.", "Lets you open the door safely."),
  c("control-knobs", "Control knobs", 51, 56, [0.3, 0.31, 0.41], "Each knob turns a gas valve: a bigger turn lets more gas through and the flame grows.", "You choose the heat, and the same knob shuts the gas off."),
  c("thermostat-gauge", "Thermostat gauge", 56, 61, [0, 0.31, 0.39], "A sensor in the cavity moves the needle as the temperature rises.", "Shows when the oven is preheated and whether it holds the set heat."),
  // --- gas path (door open) ---
  c("gas-valve", "Gas shut-off valve", 62, 67, [0.62, 0.05, -0.56], "A quarter-turn lever: handle in line with the pipe means open.", "A manual shut-off for installation, service and emergencies."),
  c("gas-pipe", "Gas supply pipe", 67, 72, [0.62, -0.25, -0.56], "A rigid pipe carries natural gas from the wall to the back of the oven.", "Gas is the only fuel and heat source: no gas, no baking."),
  c("gas-regulator", "Gas regulator", 72, 77, [0.5, -0.42, -0.5], "Reduces the line pressure to a low, steady level with a spring and diaphragm.", "A constant pressure gives a constant flame size, and too much pressure is dangerous."),
  c("oven-burner", "Oven burner tube", 77, 82, [0, -0.29, 0.1], "A hollow steel tube with rows of small ports. Gas mixes with air as it flows through.", "Spreads the fuel into many small flames for even heat from below."),
  c("igniter", "Igniter", 82, 87, [-0.2, -0.24, 0.04], "An electric element glows hot (or makes a spark) when the knob is turned.", "Lights the gas safely, so no pilot flame burns all day and wastes gas."),
  c("burner-flame", "Burner flame", 87, 92, [0, -0.24, 0.1], "Gas and air burn blue: methane plus oxygen gives heat, CO2 and water vapor.", "Blue means clean burning. The water vapor is why gas ovens stay slightly humid."),
  c("burner-baffle", "Baffle plate", 92, 97, [0.15, -0.19, -0.2], "A slotted steel plate above the burner. Hot air rises through the slots.", "Spreads the heat evenly and keeps drips off the flame."),
  c("thermocouple", "Thermocouple safety", 97, 102, [0.27, -0.22, 0.1], "A metal tip sits in the flame and makes a tiny voltage that holds the safety valve open.", "If the flame goes out the voltage drops, the valve closes and no raw gas leaks."),
  // --- inside the cavity ---
  c("oven-cavity", "Oven cavity", 102, 107, [-0.29, -0.05, 0.0], "A box of enamel-coated steel with smooth walls that reflect the heat.", "Holds hot, moist air around the food and wipes clean easily."),
  c("oven-rack-lower", "Lower rack", 107, 112, [0, -0.1, 0.32], "A wire rack that slides on side rails.", "The low position suits big roasts like a turkey and browns the bottom."),
  c("oven-rack-upper", "Upper rack", 112, 117, [0, 0.07, 0.32], "A second rack closer to the top, where the hot air collects.", "Pies and bread get gentle top browning here."),
  c("thermostat-sensor", "Thermostat sensor", 117, 122, [0.2, 0.13, -0.27], "A sealed bulb of liquid expands with heat and pushes a diaphragm in the gas valve through a thin tube.", "It is the oven's brain: it throttles the gas to hold the set temperature, with no electronics."),
  c("oven-light", "Oven lamp", 122, 127, [0, 0.14, -0.25], "A heat-proof bulb behind a glass cover, switched on when the door opens.", "You can see the food without opening the door."),
  c("flue-vent", "Flue vent", 127, 132, [0, 0.5, -0.3], "Slots at the rear of the cooktop let the exhaust gases out.", "Burning gas makes CO2 and steam. The vent lets them out and lets fresh air in for the flame."),
  c("door-seal", "Door gasket", 132, 137, [-0.31, -0.05, 0.34], "A soft heat-proof seal around the opening that the door presses against.", "Stops hot air leaking, so the temperature stays steady and gas isn't wasted."),
  c("storage-drawer", "Storage drawer", 137, 142, [0, -0.395, 0.4], "A pull-out drawer under the cavity.", "Stores pans and trays (some models use it as a warming drawer)."),
  // --- loading the food ---
  c("roasting-pan", "Roasting pan", 147, 152, { follow: "turkey", off: [0, 0.26, 0] }, "A heavy metal pan with low sides and a rack or vegetables under the bird.", "Catches the drippings for gravy and lets hot air reach the whole bird."),
  c("turkey", "Turkey", 152, 157, { follow: "turkey", off: [0, 0.3, 0] }, "Roasts at about 190 C (375 F) on the lower rack.", "Gas heat is moist, so the skin crisps while the meat stays juicy."),
  c("meat-thermometer", "Meat thermometer", 157, 162, { follow: "turkey", off: [0, 0.42, 0] }, "A probe in the thickest part reads the inside temperature.", "The turkey is safe at 74 C (165 F). It is the only reliable test for doneness."),
  // --- roasting (door closed) ---
  c("cooktop", "Cooktop", 165, 170, [0, 0.47, 0.28], "A sealed black surface on top of the oven that carries the burners and grates.", "Gives you a second heat source for pots while the oven roasts."),
  c("stove-burners", "Stovetop burners", 170, 175, [-0.19, 0.5, 0.17], "Each burner cap spreads gas through small ports into a ring of blue flames.", "Fast, visible heat that you can change instantly for boiling or simmering."),
  c("stove-grates", "Stovetop grates", 175, 180, [0.19, 0.55, 0.17], "A cast-iron grid above each burner.", "Holds pots at the right height above the flame."),
  c("gravy-pot", "Gravy pot", 180, 185, [0.19, 0.7, -0.15], "A covered pot simmering on low flame.", "Gravy and sauces cook on the stovetop while the oven roasts."),
  // --- pies ---
  c("pie-a", "Pumpkin pie", 193, 198, { follow: "pie-a", off: [0, 0.18, 0] }, "Slides onto the upper rack, where the heat is gentler.", "Bakes the filling through and gives the crust a golden top."),
  c("pie-b", "Second pie", 198, 203, { follow: "pie-b", off: [0, 0.18, 0] }, "Both pies share the rack while the turkey keeps roasting below.", "One oven cooks the whole dinner at once."),
  c("range-hood", "Range hood", 204, 209, [0, 1.2, -0.35], "A fan and filter above the cooktop pull air up and out.", "Removes steam, grease and combustion gases from the kitchen."),
  c("counter-left", "Counter beside the oven", 209, 214, [-0.8, 0.5, 0.1], "A heat-resistant worktop next to the cooktop.", "A landing space for hot trays and pots."),
  c("control-panel", "Control panel", 214, 219, [0, 0.31, 0.41], "A panel that holds the knobs and gauge, away from the heat of the cavity.", "Keeps the controls cool and in easy reach."),
  // --- shutting down ---
  c("control-knobs", "Turn it off", 247, 252, [0.3, 0.31, 0.41], "Turning the knob to OFF closes the valve, the gas stops and the flame dies.", "A gas oven cools quickly once the fuel is cut."),
  // --- Thanksgiving table ---
  c("dinner-plates", "Dinner plates", 258, 262, [1.65, 0.38, 0.12], "Set for the whole family.", "Thanksgiving is about sharing the meal."),
  c("cranberry-bowl", "Cranberry sauce", 262, 266, [2.55, 0.42, 0.1], "Simmered on the stovetop, then chilled.", "The tart red side that goes with the turkey."),
  c("cornucopia", "Cornucopia", 266, 270, [2.2, 0.5, 0.35], "The 'horn of plenty', overflowing with fruit.", "A harvest symbol of abundance."),
  c("candles", "Candles", 270, 274, [1.75, 0.55, 0.8], "A warm light for the table.", "Sets the mood for the evening feast."),
  c("pumpkin-table", "Table pumpkin", 274, 278, [2.9, 0.5, 0.6], "A pumpkin used as decoration.", "The same fruit that goes into the pies."),
  // --- finale ---
  c("autumn-wreath", "Autumn wreath", 281, 285, [0, 1.3, -0.58], "Dried leaves and berries on a ring.", "Welcomes guests to the harvest holiday."),
  c("leaf-garland", "Pennant garland", 285, 289, [-1.0, 2.15, -0.56], "Felt pennants in autumn colors.", "Fills the wall with harvest colors."),
  c("fairy-lights", "Fairy lights", 289, 293, [-1.0, 2.7, -0.56], "A string of small warm lights.", "Makes the kitchen glow in the evening."),
  c("indian-corn", "Indian corn", 293, 297, [-0.75, 0.55, 0.22], "Dried corn with multicolored kernels.", "A traditional symbol of the harvest."),
  c("falling-leaves", "Falling leaves", 297, 300, [1.0, 1.5, 1.2], "Leaves drift down in autumn colors.", "The season that gives Thanksgiving its name and mood."),
];
