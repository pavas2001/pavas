/* All site content lives here. Change a price, a dish or an opening hour
   in this file and every section picks it up. Prices marked as sample in
   the footer are placeholders until the owner confirms them. */
window.DATA = {
  name: "The Wok",
  tagline: "Chinese kitchen by the sea",
  phone: "+91 98765 43210",
  address: "Beach Road, by the lighthouse",
  // 0 = Sunday … 6 = Saturday; null = closed
  hours: {
    0: ["12:00", "23:30"], 1: null, 2: ["12:00", "23:30"], 3: ["12:00", "23:30"],
    4: ["12:00", "23:30"], 5: ["12:00", "00:30"], 6: ["12:00", "00:30"]
  },
  slots: ["12:30", "13:30", "14:30", "19:00", "19:30", "20:00", "20:30", "21:00", "21:30", "22:00"],

  // The 8 dishes on the hero table, in table order
  signature: ["xlb", "wontons", "kungpao", "greens", "duck", "dandan", "friedrice", "mango"],

  dishes: {
    xlb:       { name: "Truffle Xiao Long Bao", cn: "小笼包", cat: "start", price: 595, veg: false, kind: "xlb",
                 desc: "Six soup dumplings, eighteen pleats each, a shaving of black truffle and ginger vinegar.", props: ["ginger", "chilli", "anise", "spring"] },
    wontons:   { name: "Red Oil Wontons", cn: "红油抄手", cat: "start", price: 545, veg: false, kind: "wontons",
                 desc: "Silky pork wontons in Sichuan chilli oil and black vinegar, crushed peanuts, sesame.", props: ["chilli", "garlic", "spring", "pepper"] },
    kungpao:   { name: "Kung Pao Prawns", cn: "宫保虾球", cat: "wok", price: 695, veg: false, kind: "kungpao",
                 desc: "Tiger prawns, dried red chillies and roasted cashews, tossed over a roaring flame.", props: ["chilli", "cashew", "pepper", "spring"] },
    greens:    { name: "Fire-Tossed Pak Choi", cn: "炒白菜", cat: "wok", price: 495, veg: true, kind: "greens",
                 desc: "Baby pak choi with wok-charred edges, golden fried garlic and a whisper of chilli.", props: ["garlic", "chilli", "bokchoy", "ginger"] },
    duck:      { name: "Cantonese Roast Duck", cn: "烧鸭", cat: "roast", price: 1295, veg: false, kind: "duck",
                 desc: "Lacquered mahogany skin, fanned and served with plum sauce, cucumber and spring onion.", props: ["anise", "spring", "ginger", "lime"] },
    dandan:    { name: "Dan Dan Noodles", cn: "担担面", cat: "noodles", price: 545, veg: false, kind: "dandan",
                 desc: "Hand-pulled noodles in chilli-sesame sauce with crispy minced chicken and peanuts.", props: ["chilli", "pepper", "spring", "garlic"] },
    friedrice: { name: "Prawn Wok Fried Rice", cn: "虾仁炒饭", cat: "noodles", price: 575, veg: false, kind: "friedrice",
                 desc: "Smoky jasmine rice, egg, pink prawns and a spoon of house XO sauce.", props: ["spring", "chilli", "lime", "garlic"] },
    mango:     { name: "Mango Pomelo Sago", cn: "杨枝甘露", cat: "sweet", price: 395, veg: true, kind: "mango",
                 desc: "Chilled mango cream, sago pearls, mango cubes and bright pomelo.", props: ["mint", "mango", "lychee", "lime"] },
    pepperchicken: { name: "Black Pepper Chicken", cn: "黑椒鸡", cat: "wok", price: 745, veg: false, kind: "chicken",
                 desc: "Chicken thigh seared hard with cracked black pepper, onion and peppers." },
    broccoli:  { name: "Garlic Broccoli", cn: "蒜蓉西兰花", cat: "wok", price: 445, veg: true, kind: "broccoli",
                 desc: "Tender-crisp broccoli tossed with garlic, ginger and a splash of Shaoxing." },
    siumai:    { name: "Prawn Siu Mai", cn: "烧卖", cat: "start", price: 525, veg: false, kind: "siumai",
                 desc: "Open-top prawn and pork dumplings crowned with tobiko." },
    springroll:{ name: "Crispy Vegetable Spring Rolls", cn: "春卷", cat: "start", price: 395, veg: true, kind: "rolls",
                 desc: "Shatter-crisp rolls of cabbage, carrot and glass noodles, sweet chilli dip." },
    charsiu:   { name: "Honey Char Siu", cn: "叉烧", cat: "roast", price: 895, veg: false, kind: "charsiu",
                 desc: "Slow-roasted pork shoulder glazed with honey and red fermented bean curd." },
    porkbelly: { name: "Crispy Pork Belly", cn: "脆皮烧肉", cat: "roast", price: 945, veg: false, kind: "belly",
                 desc: "Crackling skin, juicy layers, hot mustard on the side." },
    hakka:     { name: "Hakka Noodles", cn: "客家炒面", cat: "noodles", price: 445, veg: true, kind: "noodles",
                 desc: "Wok-tossed noodles with cabbage, peppers and spring onion." },
    pudding:   { name: "Coconut Pudding", cn: "椰汁糕", cat: "sweet", price: 345, veg: true, kind: "pudding",
                 desc: "Silky coconut milk pudding with toasted coconut flakes." },
    sesame:    { name: "Sesame Balls", cn: "煎堆", cat: "sweet", price: 325, veg: true, kind: "sesame",
                 desc: "Crisp glutinous rice balls filled with black sesame paste." },
    pancake:   { name: "Mango Pancake", cn: "芒果班戟", cat: "sweet", price: 375, veg: true, kind: "pancake",
                 desc: "Thin crêpe folded around fresh mango and whipped cream." }
  },

  tableTabs: [
    ["start", "To start"], ["wok", "From the wok"], ["roast", "From the roast"],
    ["noodles", "Noodles & rice"], ["sweet", "Something sweet"]
  ],

  combos: [
    { tag: "Chef's pick", name: "Dim Sum Party Box", items: "12 dumplings · 3 sauces · jasmine tea", kind: "xlb", rating: 4.9, old: 2190, price: 1690 },
    { tag: "Signature", name: "Roast Duck Feast", items: "Half duck · pancakes · fried rice", kind: "duck", rating: 4.8, old: 3450, price: 2750 },
    { tag: "Date night", name: "Wok & Spritz for Two", items: "2 wok mains · 2 spritzes · dessert", kind: "kungpao", rating: 4.8, old: 2790, price: 2190 },
    { tag: "Group", name: "Sunset Table for Six", items: "Sharing menu for 6 · deck seating", kind: "friedrice", rating: 4.9, old: 8900, price: 6990 }
  ],

  dining: [
    ["Roast Duck", "Lacquered in our own ovens every afternoon.", "duck", "#6b1d12", "#c4622a"],
    ["Dim Sum", "Folded by hand, eighteen pleats a dumpling.", "xlb", "#3d4a2a", "#a9b46a"],
    ["The Wok Station", "Six burners, one roar, wok hei in every plate.", "fire", "#2a0d06", "#ff7a1a"],
    ["Hand-Pulled Noodles", "Stretched to order, slapped on the steel bench.", "dandan", "#5a2a10", "#e8b25a"],
    ["Oolong Service", "Gongfu tea poured at your table.", "tea", "#263322", "#88a070"],
    ["Sichuan Pantry", "Chillies, peppercorns and black vinegar we import ourselves.", "kungpao", "#4a0f10", "#d1402a"],
    ["Dumpling Bar", "Sit at the counter and watch them fold.", "wontons", "#40221a", "#d9a37a"],
    ["The Bar", "Tea-infused cocktails and a long list of baijiu.", "glass", "#150f1e", "#e0a43a"],
    ["Long Tables", "Big round lazy susans for big families.", "table", "#2f1a12", "#c78a4e"]
  ],

  menuChapters: [
    { name: "Dim Sum", cn: "点心", note: "Steamed, fried and folded by hand", art: "xlb",
      items: [["Truffle Xiao Long Bao", "小笼包", 595, 0], ["Prawn Har Gow", "虾饺", 545, 0], ["Prawn Siu Mai", "烧卖", 525, 0], ["Crystal Vegetable Dumplings", "素饺", 445, 1], ["Crispy Spring Rolls", "春卷", 395, 1], ["Red Oil Wontons", "红油抄手", 545, 0]] },
    { name: "From the Wok", cn: "镬气", note: "Seared hard over a roaring flame", art: "kungpao",
      items: [["Kung Pao Prawns", "宫保虾球", 695, 0], ["Black Pepper Chicken", "黑椒鸡", 745, 0], ["Fire-Tossed Pak Choi", "炒白菜", 495, 1], ["Garlic Broccoli", "蒜蓉西兰花", 445, 1], ["Mapo Tofu", "麻婆豆腐", 525, 1], ["Chilli Lamb", "孜然羊肉", 845, 0]] },
    { name: "Roast", cn: "烧味", note: "From our own ovens, every afternoon", art: "duck",
      items: [["Cantonese Roast Duck", "烧鸭", 1295, 0], ["Honey Char Siu", "叉烧", 895, 0], ["Crispy Pork Belly", "脆皮烧肉", 945, 0], ["Soy Chicken", "豉油鸡", 795, 0], ["Roast Platter for Two", "烧味拼盘", 1795, 0]] },
    { name: "Noodles & Rice", cn: "面饭", note: "Pulled, wok-tossed and steamed to order", art: "dandan",
      items: [["Dan Dan Noodles", "担担面", 545, 0], ["Hakka Noodles", "客家炒面", 445, 1], ["Prawn Wok Fried Rice", "虾仁炒饭", 575, 0], ["Egg Fried Rice", "蛋炒饭", 395, 1], ["Beef Ho Fun", "干炒牛河", 695, 0], ["Steamed Jasmine Rice", "白饭", 195, 1]] },
    { name: "Bar & Tea", cn: "酒茶", note: "Tea-infused cocktails and gongfu tea", art: "glass",
      items: [["Sichuan Rita", "川味玛格丽特", 695, 1], ["Jasmine Negroni", "茉莉尼格罗尼", 745, 1], ["Lychee Spritz", "荔枝气泡", 645, 1], ["Oolong Fashioned", "乌龙古典", 795, 1], ["Iron Goddess Oolong, pot", "铁观音", 345, 1], ["Aged Pu-erh, pot", "普洱", 395, 1]] },
    { name: "Tasting", cn: "品鉴", note: "Seven courses, the chef's choice", art: "mango",
      items: [["The Wok Tasting, per guest", "品鉴菜单", 2950, 0], ["Vegetarian Tasting, per guest", "素食品鉴", 2450, 1], ["Tea pairing", "配茶", 950, 1], ["Cocktail pairing", "配酒", 1450, 1]] }
  ],

  cocktails: [
    ["Sichuan Rita", "Tequila, lime, Sichuan pepper salt", "#e5452b", "#3a0b07", "coupe"],
    ["Neon Sour", "Gin, yuzu, egg white, butterfly pea", "#ff3e8a", "#1a0a2e", "rocks"],
    ["Jasmine Negroni", "Jasmine gin, Campari, vermouth", "#c9182b", "#2a0707", "rocks"],
    ["Oolong Fashioned", "Oolong bourbon, demerara, bitters", "#b8641c", "#1e1009", "rocks"],
    ["Yuzu Sunset", "Vodka, yuzu, blood orange, soda", "#ff8a1f", "#3a1407", "highball"],
    ["Lychee Spritz", "Lychee, prosecco, rose, soda", "#f4b9c4", "#2a1018", "wine"],
    ["Golden Coupe", "Rum, honey, ginger, gold leaf", "#f0b429", "#2a1a05", "coupe"],
    ["Champagne Rain", "Champagne, osmanthus, pear", "#f3dc8c", "#1d1a10", "flute"]
  ],

  offers: [
    { kicker: "Today's", title: "Special food menu", text: "Five plates the chef is cooking today only. Ask your server.", cta: "See today's menu", kind: "kungpao" },
    { kicker: "Saturday & Sunday", title: "Dim sum brunch feast", text: "Hand-folded dim sum, bottomless jasmine tea. Save 30% before 2 PM.", cta: "Book brunch", kind: "xlb" },
    { kicker: "Every day 5–7 PM", title: "Happy hour", text: "Two tea-infused cocktails for the price of one, on the sunset deck.", cta: "Reserve the deck", kind: "glass" },
    { kicker: "Every Friday", title: "Duck night", text: "Whole Cantonese roast duck carved at your table, 24/7 roast delivery.", cta: "Order now", kind: "duck" }
  ],

  nights: [
    { day: "Thursday", title: "Ladies Night", cat: "Night", text: "Two complimentary cocktails for ladies from 8 PM, DJ from 9.", hue: ["#3a0f2a", "#ff3e8a"] },
    { day: "Friday", title: "Neon Fridays", cat: "Party", text: "Neon cocktails, house DJ and the dumpling bar open till late.", hue: ["#0f1030", "#38d9ff"] },
    { day: "Saturday", title: "Live Sets", cat: "Music", text: "Live jazz and soul on the deck from 8:30 PM.", hue: ["#2a1505", "#ffb02e"] },
    { day: "Sunday", title: "Sunset Sessions", cat: "Sundowner", text: "Spritzes and small plates as the sun drops into the sea.", hue: ["#3a1407", "#ff7a3a"] },
    { day: "Daily", title: "After Work", cat: "Happy hour", text: "5 to 7 PM: two cocktails for one and half-price dim sum baskets.", hue: ["#2a1a05", "#f0c040"] },
    { day: "Sunday", title: "Slow Sundays", cat: "Brunch", text: "Long brunch, bottomless tea, kids eat free.", hue: ["#1f2a14", "#a8d060"] },
    { day: "Any day", title: "Book the Bar", cat: "Private", text: "Take over the bar for up to 40 guests.", hue: ["#22080c", "#e0455a"] },
    { day: "Wednesday", title: "Bartender's Choice", cat: "Tasting", text: "Tell us a mood, get a cocktail made for it.", hue: ["#100a26", "#9b6bff"] }
  ],

  zones: [
    ["Bar counter", "Watch the bartenders work", "#1a0f1e", "#e0a43a"],
    ["Terrace", "Open air under the lanterns", "#2a1608", "#ffb02e"],
    ["Lounge", "Low sofas, quiet corners", "#22080c", "#c9182b"],
    ["Sunset deck", "Front row to the sea", "#3a1407", "#ff7a3a"]
  ]
};
