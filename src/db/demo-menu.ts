/**
 * DEMO menu for the fictional "Kesar Kulhad Kitchen", Kanpur. Prices in rupees here (converted to
 * paise by the seed). `pop` = relative popularity used to generate history; `r` = recipe per Full
 * portion as [ingredient key, quantity in the ingredient's unit].
 */
export type DemoIngredient = { key: string; name: string; unit: "kg" | "l" | "pc" | "pack"; cat: string; cost: number; reorder: number; par: number; pack: number; lead: number; supplier: string };

export const SUPPLIERS = [
  { key: "dairy", name: "Gwala Dairy Supplies (DEMO)", phone: "9000030001" },
  { key: "meat", name: "Fresh Cuts Meat Mart (DEMO)", phone: "9000030002" },
  { key: "veg", name: "Naubasta Mandi Vegetables (DEMO)", phone: "9000030003" },
  { key: "grocery", name: "Kanpur Kirana Wholesale (DEMO)", phone: "9000030004" },
  { key: "bev", name: "Cool Drinks Distributors (DEMO)", phone: "9000030005" },
];

export const INGREDIENTS: DemoIngredient[] = [
  { key: "paneer", name: "Paneer", unit: "kg", cat: "Dairy", cost: 380, reorder: 6, par: 20, pack: 1, lead: 1, supplier: "dairy" },
  { key: "butter", name: "Butter", unit: "kg", cat: "Dairy", cost: 520, reorder: 3, par: 8, pack: 0.5, lead: 1, supplier: "dairy" },
  { key: "cream", name: "Fresh cream", unit: "l", cat: "Dairy", cost: 220, reorder: 3, par: 10, pack: 1, lead: 1, supplier: "dairy" },
  { key: "milk", name: "Milk", unit: "l", cat: "Dairy", cost: 60, reorder: 10, par: 40, pack: 1, lead: 1, supplier: "dairy" },
  { key: "curd", name: "Curd", unit: "kg", cat: "Dairy", cost: 80, reorder: 5, par: 15, pack: 1, lead: 1, supplier: "dairy" },
  { key: "ghee", name: "Desi ghee", unit: "kg", cat: "Dairy", cost: 600, reorder: 2, par: 6, pack: 1, lead: 2, supplier: "dairy" },
  { key: "cheese", name: "Processed cheese", unit: "kg", cat: "Dairy", cost: 500, reorder: 1, par: 4, pack: 1, lead: 2, supplier: "dairy" },
  { key: "khoya", name: "Khoya", unit: "kg", cat: "Dairy", cost: 400, reorder: 1, par: 4, pack: 1, lead: 1, supplier: "dairy" },
  { key: "icecream", name: "Vanilla ice cream", unit: "l", cat: "Dairy", cost: 250, reorder: 2, par: 8, pack: 1, lead: 2, supplier: "dairy" },
  { key: "chicken", name: "Chicken (curry cut)", unit: "kg", cat: "Meat", cost: 220, reorder: 6, par: 20, pack: 1, lead: 1, supplier: "meat" },
  { key: "chickenb", name: "Chicken (boneless)", unit: "kg", cat: "Meat", cost: 320, reorder: 5, par: 15, pack: 1, lead: 1, supplier: "meat" },
  { key: "mutton", name: "Mutton", unit: "kg", cat: "Meat", cost: 750, reorder: 3, par: 8, pack: 1, lead: 1, supplier: "meat" },
  { key: "fish", name: "Fish (basa fillet)", unit: "kg", cat: "Meat", cost: 450, reorder: 2, par: 5, pack: 1, lead: 2, supplier: "meat" },
  { key: "egg", name: "Eggs", unit: "pc", cat: "Meat", cost: 7, reorder: 60, par: 180, pack: 30, lead: 1, supplier: "meat" },
  { key: "onion", name: "Onion", unit: "kg", cat: "Vegetables", cost: 35, reorder: 15, par: 50, pack: 1, lead: 1, supplier: "veg" },
  { key: "tomato", name: "Tomato", unit: "kg", cat: "Vegetables", cost: 40, reorder: 12, par: 40, pack: 1, lead: 1, supplier: "veg" },
  { key: "potato", name: "Potato", unit: "kg", cat: "Vegetables", cost: 25, reorder: 10, par: 35, pack: 1, lead: 1, supplier: "veg" },
  { key: "capsicum", name: "Capsicum", unit: "kg", cat: "Vegetables", cost: 80, reorder: 3, par: 10, pack: 1, lead: 1, supplier: "veg" },
  { key: "mushroom", name: "Mushroom", unit: "kg", cat: "Vegetables", cost: 200, reorder: 2, par: 6, pack: 0.2, lead: 1, supplier: "veg" },
  { key: "spinach", name: "Spinach", unit: "kg", cat: "Vegetables", cost: 40, reorder: 2, par: 8, pack: 1, lead: 1, supplier: "veg" },
  { key: "peas", name: "Green peas (frozen)", unit: "kg", cat: "Vegetables", cost: 120, reorder: 3, par: 10, pack: 1, lead: 2, supplier: "veg" },
  { key: "cauli", name: "Cauliflower", unit: "kg", cat: "Vegetables", cost: 40, reorder: 3, par: 10, pack: 1, lead: 1, supplier: "veg" },
  { key: "mixveg", name: "Mixed vegetables", unit: "kg", cat: "Vegetables", cost: 60, reorder: 5, par: 15, pack: 1, lead: 1, supplier: "veg" },
  { key: "gg", name: "Ginger-garlic paste", unit: "kg", cat: "Vegetables", cost: 150, reorder: 2, par: 6, pack: 1, lead: 1, supplier: "veg" },
  { key: "lemon", name: "Lemon", unit: "pc", cat: "Vegetables", cost: 4, reorder: 40, par: 150, pack: 10, lead: 1, supplier: "veg" },
  { key: "coconut", name: "Coconut", unit: "pc", cat: "Vegetables", cost: 40, reorder: 6, par: 20, pack: 1, lead: 2, supplier: "veg" },
  { key: "rice", name: "Basmati rice", unit: "kg", cat: "Grocery", cost: 110, reorder: 15, par: 50, pack: 25, lead: 2, supplier: "grocery" },
  { key: "atta", name: "Atta (wheat flour)", unit: "kg", cat: "Grocery", cost: 38, reorder: 15, par: 50, pack: 10, lead: 2, supplier: "grocery" },
  { key: "maida", name: "Maida", unit: "kg", cat: "Grocery", cost: 40, reorder: 10, par: 30, pack: 10, lead: 2, supplier: "grocery" },
  { key: "besan", name: "Besan", unit: "kg", cat: "Grocery", cost: 90, reorder: 2, par: 8, pack: 1, lead: 2, supplier: "grocery" },
  { key: "toor", name: "Toor dal", unit: "kg", cat: "Grocery", cost: 150, reorder: 4, par: 15, pack: 5, lead: 2, supplier: "grocery" },
  { key: "urad", name: "Whole urad (black dal)", unit: "kg", cat: "Grocery", cost: 130, reorder: 4, par: 12, pack: 5, lead: 2, supplier: "grocery" },
  { key: "rajma", name: "Rajma", unit: "kg", cat: "Grocery", cost: 140, reorder: 2, par: 8, pack: 5, lead: 2, supplier: "grocery" },
  { key: "chole", name: "Kabuli chana", unit: "kg", cat: "Grocery", cost: 110, reorder: 3, par: 10, pack: 5, lead: 2, supplier: "grocery" },
  { key: "oil", name: "Refined oil", unit: "l", cat: "Grocery", cost: 150, reorder: 10, par: 40, pack: 15, lead: 2, supplier: "grocery" },
  { key: "spice", name: "Masala / spice mix", unit: "kg", cat: "Grocery", cost: 500, reorder: 2, par: 8, pack: 1, lead: 3, supplier: "grocery" },
  { key: "sugar", name: "Sugar", unit: "kg", cat: "Grocery", cost: 45, reorder: 5, par: 20, pack: 5, lead: 2, supplier: "grocery" },
  { key: "tea", name: "Tea leaves", unit: "kg", cat: "Grocery", cost: 500, reorder: 1, par: 3, pack: 1, lead: 3, supplier: "grocery" },
  { key: "coffee", name: "Coffee powder", unit: "kg", cat: "Grocery", cost: 800, reorder: 0.5, par: 2, pack: 0.5, lead: 3, supplier: "grocery" },
  { key: "noodles", name: "Hakka noodles", unit: "kg", cat: "Grocery", cost: 120, reorder: 4, par: 12, pack: 5, lead: 2, supplier: "grocery" },
  { key: "sauce", name: "Chinese sauces (soy/chilli/schezwan)", unit: "l", cat: "Grocery", cost: 180, reorder: 3, par: 10, pack: 5, lead: 3, supplier: "grocery" },
  { key: "batter", name: "Dosa / idli batter", unit: "kg", cat: "Grocery", cost: 60, reorder: 8, par: 25, pack: 5, lead: 1, supplier: "grocery" },
  { key: "mango", name: "Mango pulp", unit: "l", cat: "Grocery", cost: 200, reorder: 2, par: 6, pack: 1, lead: 3, supplier: "grocery" },
  { key: "kulhad", name: "Kulhad (clay cup)", unit: "pc", cat: "Packaging", cost: 4, reorder: 100, par: 400, pack: 100, lead: 3, supplier: "grocery" },
  { key: "box", name: "Takeaway container", unit: "pc", cat: "Packaging", cost: 6, reorder: 100, par: 500, pack: 100, lead: 3, supplier: "grocery" },
  { key: "softdrink", name: "Soft drink (300 ml)", unit: "pc", cat: "Beverages", cost: 20, reorder: 24, par: 96, pack: 24, lead: 2, supplier: "bev" },
  { key: "water", name: "Mineral water (1 l)", unit: "pc", cat: "Beverages", cost: 8, reorder: 24, par: 120, pack: 12, lead: 2, supplier: "bev" },
];

export type DemoItem = { code: string; name: string; type: "veg" | "nonveg" | "egg"; price: number; pop: number; v?: [string, number, number][]; r: [string, number][]; desc?: string; prep?: number; pack?: number; agg?: boolean; addons?: string[] };
export type DemoCategory = { name: string; station: string; items: DemoItem[] };

const gravy = (main: [string, number][], rich = true): [string, number][] => [...main, ["onion", 0.08], ["tomato", 0.1], ["gg", 0.01], ["oil", 0.02], ["spice", 0.012], ...(rich ? ([["butter", 0.015], ["cream", 0.03]] as [string, number][]) : [])];
const chinese = (main: [string, number][]): [string, number][] => [...main, ["capsicum", 0.03], ["onion", 0.04], ["sauce", 0.025], ["oil", 0.03], ["maida", 0.02]];
const tandoor = (main: [string, number][]): [string, number][] => [...main, ["curd", 0.05], ["spice", 0.01], ["oil", 0.01], ["lemon", 1]];
const HF: (half: number, full: number) => [string, number, number][] = (half, full) => [
  ["Half", half, 0.55],
  ["Full", full, 1],
];

export const MENU: DemoCategory[] = [
  {
    name: "Soups",
    station: "CHINESE",
    items: [
      { code: "SP01", name: "Tomato Shorba", type: "veg", price: 129, pop: 3, r: [["tomato", 0.2], ["butter", 0.01], ["cream", 0.02], ["spice", 0.004]] },
      { code: "SP02", name: "Sweet Corn Veg Soup", type: "veg", price: 139, pop: 4, r: [["mixveg", 0.08], ["maida", 0.01], ["sauce", 0.005]] },
      { code: "SP03", name: "Hot & Sour Veg Soup", type: "veg", price: 139, pop: 5, r: [["mixveg", 0.08], ["sauce", 0.015], ["maida", 0.01]] },
      { code: "SP04", name: "Veg Manchow Soup", type: "veg", price: 149, pop: 5, r: [["mixveg", 0.08], ["noodles", 0.03], ["oil", 0.02], ["sauce", 0.015]] },
      { code: "SP05", name: "Lemon Coriander Soup", type: "veg", price: 139, pop: 2, r: [["mixveg", 0.06], ["lemon", 1], ["maida", 0.01]] },
      { code: "SP06", name: "Chicken Hot & Sour Soup", type: "nonveg", price: 169, pop: 3, r: [["chickenb", 0.05], ["sauce", 0.015], ["egg", 1]] },
      { code: "SP07", name: "Chicken Manchow Soup", type: "nonveg", price: 179, pop: 3, r: [["chickenb", 0.05], ["noodles", 0.03], ["sauce", 0.015], ["oil", 0.02]] },
    ],
  },
  {
    name: "Tandoor Starters (Veg)",
    station: "TANDOOR",
    items: [
      { code: "TV01", name: "Paneer Tikka", type: "veg", price: 299, pop: 9, r: tandoor([["paneer", 0.2], ["capsicum", 0.04], ["onion", 0.04]]) },
      { code: "TV02", name: "Malai Paneer Tikka", type: "veg", price: 319, pop: 5, r: tandoor([["paneer", 0.2], ["cream", 0.04], ["cheese", 0.02]]) },
      { code: "TV03", name: "Achari Paneer Tikka", type: "veg", price: 309, pop: 3, r: tandoor([["paneer", 0.2], ["onion", 0.04]]) },
      { code: "TV04", name: "Hara Bhara Kebab", type: "veg", price: 249, pop: 4, r: [["spinach", 0.12], ["peas", 0.06], ["potato", 0.08], ["oil", 0.04], ["besan", 0.02]] },
      { code: "TV05", name: "Tandoori Mushroom", type: "veg", price: 269, pop: 3, r: tandoor([["mushroom", 0.2], ["capsicum", 0.03]]) },
      { code: "TV06", name: "Dahi Ke Kebab", type: "veg", price: 259, pop: 2, r: [["curd", 0.25], ["paneer", 0.04], ["besan", 0.03], ["oil", 0.05]] },
      { code: "TV07", name: "Veg Seekh Kebab", type: "veg", price: 249, pop: 2, r: [["mixveg", 0.18], ["potato", 0.06], ["besan", 0.02], ["oil", 0.02]] },
      { code: "TV08", name: "Tandoori Aloo", type: "veg", price: 229, pop: 2, r: tandoor([["potato", 0.25], ["paneer", 0.03]]) },
    ],
  },
  {
    name: "Tandoor Starters (Non-veg)",
    station: "TANDOOR",
    items: [
      { code: "TN01", name: "Chicken Tikka", type: "nonveg", price: 329, pop: 8, r: tandoor([["chickenb", 0.25]]) },
      { code: "TN02", name: "Tandoori Chicken", type: "nonveg", price: 499, pop: 8, v: HF(299, 499), r: tandoor([["chicken", 0.7]]) },
      { code: "TN03", name: "Chicken Malai Tikka", type: "nonveg", price: 349, pop: 5, r: tandoor([["chickenb", 0.25], ["cream", 0.04], ["cheese", 0.02]]) },
      { code: "TN04", name: "Mutton Seekh Kebab", type: "nonveg", price: 449, pop: 3, r: [["mutton", 0.25], ["onion", 0.04], ["spice", 0.015], ["oil", 0.02]] },
      { code: "TN05", name: "Amritsari Fish Tikka", type: "nonveg", price: 429, pop: 3, r: tandoor([["fish", 0.25], ["besan", 0.03]]) },
      { code: "TN06", name: "Chicken Reshmi Kebab", type: "nonveg", price: 349, pop: 3, r: tandoor([["chickenb", 0.25], ["cream", 0.03]]) },
      { code: "TN07", name: "Afghani Chicken", type: "nonveg", price: 529, pop: 4, v: HF(319, 529), r: tandoor([["chicken", 0.7], ["cream", 0.05]]) },
      { code: "TN08", name: "Tangdi Kebab", type: "nonveg", price: 399, pop: 2, r: tandoor([["chicken", 0.4]]) },
    ],
  },
  {
    name: "Chinese Starters",
    station: "CHINESE",
    items: [
      { code: "CS01", name: "Veg Manchurian", type: "veg", price: 229, pop: 7, v: [["Dry", 229, 1], ["Gravy", 239, 1]], r: chinese([["mixveg", 0.15], ["maida", 0.03]]) },
      { code: "CS02", name: "Chilli Paneer", type: "veg", price: 279, pop: 9, v: [["Dry", 279, 1], ["Gravy", 289, 1]], r: chinese([["paneer", 0.18]]) },
      { code: "CS03", name: "Honey Chilli Potato", type: "veg", price: 219, pop: 8, r: chinese([["potato", 0.25], ["sugar", 0.02]]) },
      { code: "CS04", name: "Crispy Corn", type: "veg", price: 219, pop: 4, r: chinese([["mixveg", 0.15]]) },
      { code: "CS05", name: "Veg Spring Roll", type: "veg", price: 209, pop: 3, r: chinese([["mixveg", 0.12], ["maida", 0.05]]) },
      { code: "CS06", name: "Paneer 65", type: "veg", price: 279, pop: 2, r: chinese([["paneer", 0.18], ["curd", 0.03]]) },
      { code: "CS07", name: "Veg Momos", type: "veg", price: 149, pop: 8, v: [["Steamed", 149, 1], ["Fried", 169, 1]], r: [["maida", 0.1], ["mixveg", 0.1], ["oil", 0.02], ["sauce", 0.01]] },
      { code: "CS08", name: "Chilli Chicken", type: "nonveg", price: 299, pop: 8, v: [["Dry", 299, 1], ["Gravy", 309, 1]], r: chinese([["chickenb", 0.22], ["egg", 1]]) },
      { code: "CS09", name: "Chicken 65", type: "nonveg", price: 309, pop: 4, r: chinese([["chickenb", 0.22], ["curd", 0.03]]) },
      { code: "CS10", name: "Dragon Chicken", type: "nonveg", price: 329, pop: 3, r: chinese([["chickenb", 0.22]]) },
      { code: "CS11", name: "Chicken Lollipop", type: "nonveg", price: 319, pop: 5, r: chinese([["chicken", 0.3], ["egg", 1]]) },
      { code: "CS12", name: "Chicken Momos", type: "nonveg", price: 179, pop: 6, v: [["Steamed", 179, 1], ["Fried", 199, 1]], r: [["maida", 0.1], ["chickenb", 0.1], ["onion", 0.03], ["oil", 0.02]] },
    ],
  },
  {
    name: "Main Course (Veg)",
    station: "KITCHEN",
    items: [
      { code: "MV01", name: "Paneer Butter Masala", type: "veg", price: 329, pop: 10, v: HF(199, 329), r: gravy([["paneer", 0.2]]), addons: ["spice"] },
      { code: "MV02", name: "Shahi Paneer", type: "veg", price: 319, pop: 7, r: gravy([["paneer", 0.2], ["khoya", 0.02]]), addons: ["spice"] },
      { code: "MV03", name: "Kadhai Paneer", type: "veg", price: 319, pop: 8, r: gravy([["paneer", 0.2], ["capsicum", 0.05]], false), addons: ["spice"] },
      { code: "MV04", name: "Palak Paneer", type: "veg", price: 299, pop: 5, r: gravy([["paneer", 0.15], ["spinach", 0.2]], false) },
      { code: "MV05", name: "Paneer Lababdar", type: "veg", price: 339, pop: 3, r: gravy([["paneer", 0.2]]) },
      { code: "MV06", name: "Malai Kofta", type: "veg", price: 309, pop: 5, r: gravy([["paneer", 0.08], ["potato", 0.1], ["khoya", 0.03]]) },
      { code: "MV07", name: "Dal Makhani", type: "veg", price: 279, pop: 10, v: HF(169, 279), r: [["urad", 0.08], ["rajma", 0.01], ["butter", 0.03], ["cream", 0.04], ["tomato", 0.06], ["spice", 0.008]] },
      { code: "MV08", name: "Dal Tadka", type: "veg", price: 219, pop: 7, r: [["toor", 0.09], ["ghee", 0.015], ["onion", 0.03], ["tomato", 0.04], ["spice", 0.006]] },
      { code: "MV09", name: "Mix Veg", type: "veg", price: 249, pop: 4, r: gravy([["mixveg", 0.25]], false) },
      { code: "MV10", name: "Chana Masala", type: "veg", price: 229, pop: 3, r: gravy([["chole", 0.1]], false) },
      { code: "MV11", name: "Aloo Gobi", type: "veg", price: 219, pop: 2, r: [["potato", 0.15], ["cauli", 0.15], ["oil", 0.03], ["spice", 0.008], ["onion", 0.04]] },
      { code: "MV12", name: "Kadhai Mushroom", type: "veg", price: 289, pop: 3, r: gravy([["mushroom", 0.2], ["capsicum", 0.04]], false) },
      { code: "MV13", name: "Veg Kolhapuri", type: "veg", price: 269, pop: 1, r: gravy([["mixveg", 0.22], ["coconut", 0.1]], false) },
      { code: "MV14", name: "Dum Aloo Banarasi", type: "veg", price: 259, pop: 2, r: gravy([["potato", 0.25]]) },
      { code: "MV15", name: "Matar Paneer", type: "veg", price: 299, pop: 4, r: gravy([["paneer", 0.15], ["peas", 0.08]], false) },
    ],
  },
  {
    name: "Main Course (Non-veg)",
    station: "KITCHEN",
    items: [
      { code: "MN01", name: "Butter Chicken", type: "nonveg", price: 449, pop: 10, v: HF(279, 449), r: gravy([["chickenb", 0.28]]), addons: ["spice"] },
      { code: "MN02", name: "Kadhai Chicken", type: "nonveg", price: 419, pop: 6, v: HF(259, 419), r: gravy([["chicken", 0.35], ["capsicum", 0.05]], false), addons: ["spice"] },
      { code: "MN03", name: "Chicken Curry (Home style)", type: "nonveg", price: 379, pop: 5, r: gravy([["chicken", 0.35]], false) },
      { code: "MN04", name: "Chicken Changezi", type: "nonveg", price: 459, pop: 3, r: gravy([["chicken", 0.35], ["cream", 0.03]]) },
      { code: "MN05", name: "Mutton Rogan Josh", type: "nonveg", price: 549, pop: 4, r: gravy([["mutton", 0.3], ["curd", 0.05]], false) },
      { code: "MN06", name: "Mutton Korma", type: "nonveg", price: 569, pop: 2, r: gravy([["mutton", 0.3], ["khoya", 0.02]]) },
      { code: "MN07", name: "Egg Curry", type: "egg", price: 249, pop: 3, r: gravy([["egg", 3]], false) },
      { code: "MN08", name: "Fish Curry", type: "nonveg", price: 449, pop: 1, r: gravy([["fish", 0.25], ["coconut", 0.1]], false) },
      { code: "MN09", name: "Chicken Do Pyaza", type: "nonveg", price: 419, pop: 2, r: gravy([["chicken", 0.35], ["onion", 0.1]], false) },
      { code: "MN10", name: "Keema Matar", type: "nonveg", price: 479, pop: 2, r: gravy([["mutton", 0.22], ["peas", 0.06]], false) },
    ],
  },
  {
    name: "Breads",
    station: "TANDOOR",
    items: [
      { code: "BR01", name: "Tandoori Roti", type: "veg", price: 25, pop: 10, r: [["atta", 0.06]], prep: 5 },
      { code: "BR02", name: "Butter Roti", type: "veg", price: 30, pop: 9, r: [["atta", 0.06], ["butter", 0.005]], prep: 5 },
      { code: "BR03", name: "Plain Naan", type: "veg", price: 45, pop: 5, r: [["maida", 0.08], ["curd", 0.01]], prep: 6 },
      { code: "BR04", name: "Butter Naan", type: "veg", price: 55, pop: 10, r: [["maida", 0.08], ["butter", 0.008], ["curd", 0.01]], prep: 6 },
      { code: "BR05", name: "Garlic Naan", type: "veg", price: 75, pop: 7, r: [["maida", 0.08], ["butter", 0.008], ["gg", 0.005]], prep: 6 },
      { code: "BR06", name: "Laccha Paratha", type: "veg", price: 65, pop: 6, r: [["atta", 0.08], ["butter", 0.01]], prep: 6 },
      { code: "BR07", name: "Missi Roti", type: "veg", price: 45, pop: 2, r: [["atta", 0.04], ["besan", 0.03]], prep: 6 },
      { code: "BR08", name: "Stuffed Kulcha", type: "veg", price: 89, pop: 3, r: [["maida", 0.09], ["potato", 0.06], ["butter", 0.01]], prep: 8 },
      { code: "BR09", name: "Cheese Garlic Naan", type: "veg", price: 109, pop: 3, r: [["maida", 0.08], ["cheese", 0.03], ["butter", 0.008]], prep: 8 },
      { code: "BR10", name: "Rumali Roti", type: "veg", price: 40, pop: 3, r: [["maida", 0.06]], prep: 5 },
    ],
  },
  {
    name: "Rice & Biryani",
    station: "KITCHEN",
    items: [
      { code: "RB01", name: "Steamed Rice", type: "veg", price: 149, pop: 5, r: [["rice", 0.12]] },
      { code: "RB02", name: "Jeera Rice", type: "veg", price: 179, pop: 8, r: [["rice", 0.12], ["ghee", 0.01], ["spice", 0.002]] },
      { code: "RB03", name: "Veg Pulao", type: "veg", price: 209, pop: 3, r: [["rice", 0.12], ["mixveg", 0.06], ["ghee", 0.01]] },
      { code: "RB04", name: "Veg Dum Biryani", type: "veg", price: 249, pop: 5, r: [["rice", 0.15], ["mixveg", 0.1], ["ghee", 0.015], ["spice", 0.008], ["curd", 0.03]], addons: ["biryani"] },
      { code: "RB05", name: "Chicken Dum Biryani", type: "nonveg", price: 349, pop: 9, v: HF(229, 349), r: [["rice", 0.15], ["chicken", 0.25], ["ghee", 0.015], ["spice", 0.01], ["curd", 0.04], ["onion", 0.05]], addons: ["biryani"] },
      { code: "RB06", name: "Mutton Dum Biryani", type: "nonveg", price: 449, pop: 4, r: [["rice", 0.15], ["mutton", 0.22], ["ghee", 0.015], ["spice", 0.01], ["curd", 0.04]], addons: ["biryani"] },
      { code: "RB07", name: "Egg Biryani", type: "egg", price: 259, pop: 3, r: [["rice", 0.15], ["egg", 2], ["ghee", 0.012], ["spice", 0.008]], addons: ["biryani"] },
      { code: "RB08", name: "Kashmiri Pulao", type: "veg", price: 239, pop: 1, r: [["rice", 0.12], ["ghee", 0.012], ["sugar", 0.01], ["milk", 0.05]] },
    ],
  },
  {
    name: "Chinese Mains",
    station: "CHINESE",
    items: [
      { code: "CM01", name: "Veg Hakka Noodles", type: "veg", price: 199, pop: 9, r: chinese([["noodles", 0.15], ["mixveg", 0.08]]) },
      { code: "CM02", name: "Chicken Hakka Noodles", type: "nonveg", price: 249, pop: 6, r: chinese([["noodles", 0.15], ["chickenb", 0.1], ["egg", 1]]) },
      { code: "CM03", name: "Veg Fried Rice", type: "veg", price: 199, pop: 8, r: chinese([["rice", 0.12], ["mixveg", 0.08]]) },
      { code: "CM04", name: "Chicken Fried Rice", type: "nonveg", price: 249, pop: 6, r: chinese([["rice", 0.12], ["chickenb", 0.1], ["egg", 1]]) },
      { code: "CM05", name: "Schezwan Noodles", type: "veg", price: 219, pop: 5, r: chinese([["noodles", 0.15], ["mixveg", 0.08], ["sauce", 0.02]]) },
      { code: "CM06", name: "Schezwan Fried Rice", type: "veg", price: 219, pop: 4, r: chinese([["rice", 0.12], ["mixveg", 0.08], ["sauce", 0.02]]) },
      { code: "CM07", name: "Chilli Garlic Noodles", type: "veg", price: 219, pop: 3, r: chinese([["noodles", 0.15], ["gg", 0.01]]) },
      { code: "CM08", name: "Triple Schezwan Rice", type: "nonveg", price: 329, pop: 1, r: chinese([["rice", 0.12], ["noodles", 0.08], ["chickenb", 0.1], ["egg", 1]]) },
    ],
  },
  {
    name: "South Indian",
    station: "SOUTH",
    items: [
      { code: "SI01", name: "Plain Dosa", type: "veg", price: 129, pop: 4, r: [["batter", 0.18], ["oil", 0.01], ["toor", 0.03], ["coconut", 0.1]], addons: ["dosa"] },
      { code: "SI02", name: "Masala Dosa", type: "veg", price: 159, pop: 10, r: [["batter", 0.18], ["potato", 0.12], ["oil", 0.015], ["toor", 0.03], ["coconut", 0.1]], addons: ["dosa"] },
      { code: "SI03", name: "Paneer Masala Dosa", type: "veg", price: 199, pop: 5, r: [["batter", 0.18], ["paneer", 0.08], ["potato", 0.06], ["toor", 0.03], ["coconut", 0.1]], addons: ["dosa"] },
      { code: "SI04", name: "Mysore Masala Dosa", type: "veg", price: 179, pop: 5, r: [["batter", 0.18], ["potato", 0.12], ["spice", 0.005], ["toor", 0.03], ["coconut", 0.1]], addons: ["dosa"] },
      { code: "SI05", name: "Rava Masala Dosa", type: "veg", price: 189, pop: 2, r: [["maida", 0.05], ["batter", 0.1], ["potato", 0.12], ["toor", 0.03]], addons: ["dosa"] },
      { code: "SI06", name: "Onion Uttapam", type: "veg", price: 169, pop: 3, r: [["batter", 0.2], ["onion", 0.06], ["toor", 0.03], ["coconut", 0.1]] },
      { code: "SI07", name: "Idli Sambar", type: "veg", price: 109, pop: 5, r: [["batter", 0.15], ["toor", 0.04], ["coconut", 0.1]] },
      { code: "SI08", name: "Medu Vada", type: "veg", price: 119, pop: 4, r: [["urad", 0.08], ["oil", 0.04], ["toor", 0.03]] },
      { code: "SI09", name: "Sambar Vada", type: "veg", price: 129, pop: 3, r: [["urad", 0.08], ["oil", 0.04], ["toor", 0.06]] },
      { code: "SI10", name: "Cheese Dosa", type: "veg", price: 199, pop: 2, r: [["batter", 0.18], ["cheese", 0.04], ["toor", 0.03]], addons: ["dosa"] },
    ],
  },
  {
    name: "Thalis & Combos",
    station: "KITCHEN",
    items: [
      { code: "TH01", name: "Veg Thali", type: "veg", price: 249, pop: 7, r: [["paneer", 0.08], ["toor", 0.05], ["rice", 0.1], ["atta", 0.1], ["mixveg", 0.1], ["curd", 0.08], ["oil", 0.03]], desc: "Paneer sabzi, dal, seasonal veg, rice, 3 roti, raita, salad, sweet" },
      { code: "TH02", name: "Deluxe Veg Thali", type: "veg", price: 349, pop: 4, r: [["paneer", 0.12], ["urad", 0.05], ["rice", 0.12], ["atta", 0.1], ["mixveg", 0.1], ["curd", 0.08], ["khoya", 0.03], ["oil", 0.03]] },
      { code: "TH03", name: "Non-veg Thali", type: "nonveg", price: 399, pop: 4, r: [["chicken", 0.2], ["toor", 0.05], ["rice", 0.1], ["atta", 0.1], ["curd", 0.08], ["oil", 0.03]] },
      { code: "TH04", name: "Rajma Chawal", type: "veg", price: 199, pop: 5, r: [["rajma", 0.1], ["rice", 0.12], ["onion", 0.04], ["tomato", 0.05], ["ghee", 0.01]] },
      { code: "TH05", name: "Chole Bhature", type: "veg", price: 179, pop: 8, r: [["chole", 0.1], ["maida", 0.12], ["oil", 0.06], ["onion", 0.04]] },
    ],
  },
  {
    name: "Accompaniments",
    station: "KITCHEN",
    items: [
      { code: "AC01", name: "Green Salad", type: "veg", price: 99, pop: 4, r: [["onion", 0.05], ["tomato", 0.05], ["lemon", 1]], prep: 5 },
      { code: "AC02", name: "Boondi Raita", type: "veg", price: 99, pop: 6, r: [["curd", 0.15], ["besan", 0.02]], prep: 5 },
      { code: "AC03", name: "Mix Veg Raita", type: "veg", price: 109, pop: 3, r: [["curd", 0.15], ["mixveg", 0.04]], prep: 5 },
      { code: "AC04", name: "Roasted Papad", type: "veg", price: 39, pop: 5, r: [["besan", 0.01]], prep: 3 },
      { code: "AC05", name: "Masala Papad", type: "veg", price: 69, pop: 4, r: [["besan", 0.01], ["onion", 0.03], ["tomato", 0.03]], prep: 4 },
    ],
  },
  {
    name: "Desserts",
    station: "BEV",
    items: [
      { code: "DS01", name: "Gulab Jamun (2 pc)", type: "veg", price: 89, pop: 7, r: [["khoya", 0.05], ["sugar", 0.06], ["ghee", 0.01]], prep: 3 },
      { code: "DS02", name: "Rasmalai (2 pc)", type: "veg", price: 129, pop: 4, r: [["milk", 0.25], ["sugar", 0.04]], prep: 3 },
      { code: "DS03", name: "Kulfi Falooda", type: "veg", price: 159, pop: 4, r: [["milk", 0.2], ["sugar", 0.03], ["icecream", 0.05]], prep: 4 },
      { code: "DS04", name: "Gajar Halwa", type: "veg", price: 129, pop: 3, r: [["khoya", 0.04], ["milk", 0.1], ["sugar", 0.04], ["ghee", 0.015]], prep: 4 },
      { code: "DS05", name: "Kulhad Rabdi", type: "veg", price: 119, pop: 5, r: [["milk", 0.3], ["sugar", 0.03], ["kulhad", 1]], prep: 3 },
      { code: "DS06", name: "Brownie with Ice Cream", type: "egg", price: 179, pop: 3, r: [["icecream", 0.08], ["maida", 0.04], ["sugar", 0.03], ["butter", 0.02], ["egg", 1]], prep: 5 },
    ],
  },
  {
    name: "Beverages",
    station: "BEV",
    items: [
      { code: "BV01", name: "Kulhad Chai", type: "veg", price: 39, pop: 10, r: [["milk", 0.12], ["tea", 0.004], ["sugar", 0.012], ["kulhad", 1]], prep: 4 },
      { code: "BV02", name: "Masala Chai", type: "veg", price: 35, pop: 6, r: [["milk", 0.12], ["tea", 0.004], ["sugar", 0.012], ["spice", 0.001]], prep: 4 },
      { code: "BV03", name: "Filter Coffee", type: "veg", price: 59, pop: 4, r: [["milk", 0.12], ["coffee", 0.008], ["sugar", 0.01]], prep: 4 },
      { code: "BV04", name: "Cold Coffee", type: "veg", price: 129, pop: 6, r: [["milk", 0.25], ["coffee", 0.008], ["sugar", 0.02], ["icecream", 0.04]], prep: 5, addons: ["bev"] },
      { code: "BV05", name: "Sweet Lassi", type: "veg", price: 89, pop: 6, r: [["curd", 0.25], ["sugar", 0.03], ["kulhad", 1]], prep: 3 },
      { code: "BV06", name: "Kesar Lassi", type: "veg", price: 109, pop: 4, r: [["curd", 0.25], ["sugar", 0.03], ["kulhad", 1]], prep: 3 },
      { code: "BV07", name: "Mango Lassi", type: "veg", price: 119, pop: 4, r: [["curd", 0.2], ["mango", 0.06], ["sugar", 0.02]], prep: 3 },
      { code: "BV08", name: "Masala Chaas", type: "veg", price: 59, pop: 5, r: [["curd", 0.12], ["spice", 0.002]], prep: 2 },
      { code: "BV09", name: "Fresh Lime Soda", type: "veg", price: 79, pop: 6, r: [["lemon", 1], ["sugar", 0.02], ["softdrink", 0.3]], prep: 3 },
      { code: "BV10", name: "Virgin Mojito", type: "veg", price: 139, pop: 4, r: [["lemon", 1], ["sugar", 0.02], ["softdrink", 0.5]], prep: 4 },
      { code: "BV11", name: "Mineral Water (1 l)", type: "veg", price: 30, pop: 6, r: [["water", 1]], prep: 1, desc: "Sold at MRP" },
      { code: "BV12", name: "Soft Drink (300 ml)", type: "veg", price: 50, pop: 5, r: [["softdrink", 1]], prep: 1 },
    ],
  },
];

/** Add-on groups referenced by items (`addons` key). */
export const ADDON_GROUPS = [
  { key: "spice", name: "Spice level", min: 0, max: 1, addons: [["Less spicy", 0, "veg"], ["Medium", 0, "veg"], ["Extra spicy", 0, "veg"]] as [string, number, "veg" | "nonveg" | "egg"][] },
  { key: "dosa", name: "Dosa extras", min: 0, max: 3, addons: [["Extra cheese", 40, "veg"], ["Extra butter", 20, "veg"], ["Extra sambar", 25, "veg"]] as [string, number, "veg" | "nonveg" | "egg"][] },
  { key: "biryani", name: "Biryani extras", min: 0, max: 3, addons: [["Extra raita", 40, "veg"], ["Boiled egg", 25, "egg"], ["Extra salan", 30, "veg"]] as [string, number, "veg" | "nonveg" | "egg"][] },
  { key: "bev", name: "Shake extras", min: 0, max: 2, addons: [["Ice cream scoop", 40, "veg"], ["Chocolate syrup", 20, "veg"]] as [string, number, "veg" | "nonveg" | "egg"][] },
];

/** Recipes for add-ons that consume stock. */
export const ADDON_RECIPES: Record<string, [string, number][]> = {
  "Extra cheese": [["cheese", 0.03]],
  "Extra butter": [["butter", 0.01]],
  "Extra sambar": [["toor", 0.03]],
  "Extra raita": [["curd", 0.1]],
  "Boiled egg": [["egg", 1]],
  "Ice cream scoop": [["icecream", 0.06]],
};
