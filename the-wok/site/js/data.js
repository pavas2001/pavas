/* All site content lives here. Change a price, a dish or an opening hour
   in this file and every section picks it up. Prices marked as sample in
   the footer are placeholders until the owner confirms them. */
window.DATA = {
  name: "Jade Tide",
  tagline: "Chinese kitchen by the sea",
  phone: "+91 98765 43210",
  address: "Beach Road, by the lighthouse",
  photoCredit: "Photos: Unsplash (free licence)",
  // 0 = Sunday … 6 = Saturday; null = closed
  hours: {
    0: ["12:00", "23:30"], 1: null, 2: ["12:00", "23:30"], 3: ["12:00", "23:30"],
    4: ["12:00", "23:30"], 5: ["12:00", "00:30"], 6: ["12:00", "00:30"]
  },
  slots: ["12:30", "13:30", "14:30", "19:00", "19:30", "20:00", "20:30", "21:00", "21:30", "22:00"],  // The 8 dishes on the hero table, in table order
  signature: ["xlb", "kungpao", "rolls", "chicken", "prawnnoodle", "friedrice", "hakka", "chilli"],

  // img = file name in /img (photos from Unsplash, free licence)
  dishes: {
    xlb:        { name: "Pork & Ginger Dumplings", cn: "饺子", cat: "start", price: 495, veg: false, img: "d-xlb",
                  desc: "Hand-folded every morning, pan-steamed and finished with black sesame.", props: ["ginger", "chilli", "anise", "spring"] },
    dimsum:     { name: "Truffle Xiao Long Bao", cn: "小笼包", cat: "start", price: 595, veg: false, img: "d-dimsum",
                  desc: "Six soup dumplings, eighteen pleats each, a shaving of black truffle." },
    dumplings:  { name: "Jade Spinach Dumplings", cn: "翡翠饺", cat: "start", price: 425, veg: true, img: "d-dumplings",
                  desc: "Spinach skins, water chestnut, shiitake and glass noodles." },
    rolls:      { name: "Rainbow Rice Paper Rolls", cn: "米纸卷", cat: "start", price: 395, veg: true, img: "d-rolls",
                  desc: "Fresh herbs, red cabbage and carrot, peanut and sesame dip.", props: ["mint", "lime", "chilli", "spring"] },
    kungpao:    { name: "Chilli Garlic Prawn Noodles", cn: "蒜蓉虾面", cat: "wok", price: 795, veg: false, img: "d-kungpao",
                  desc: "Tiger prawns and cherry tomatoes tossed over a roaring flame with wok-charred noodles.", props: ["chilli", "garlic", "spring", "pepper"] },
    chicken:    { name: "Orange Peel Chicken", cn: "陈皮鸡", cat: "wok", price: 695, veg: false, img: "d-chicken",
                  desc: "Crisp chicken glazed in dried orange peel and chilli, broccoli on the side.", props: ["chilli", "lime", "ginger", "anise"] },
    stirfry:    { name: "Glass Noodle Stir-Fry", cn: "炒粉丝", cat: "wok", price: 545, veg: true, img: "d-stirfry",
                  desc: "Sweet potato noodles, peppers and spring greens, light soy." },
    chilli:     { name: "Sichuan Chilli Broth", cn: "麻辣汤", cat: "wok", price: 745, veg: false, img: "d-chilli",
                  desc: "Fish in a numbing chilli broth with Thai basil and dried red chillies.", props: ["chilli", "pepper", "garlic", "anise"] },
    prawnnoodle:{ name: "Prawn Noodle Soup", cn: "虾汤面", cat: "noodles", price: 645, veg: false, img: "d-prawnnoodle",
                  desc: "Prawn stock simmered overnight, soy eggs, snow peas and springy noodles.", props: ["spring", "chilli", "lime", "ginger"] },
    friedrice:  { name: "Wok Fried Rice", cn: "炒饭", cat: "noodles", price: 495, veg: true, img: "d-friedrice",
                  desc: "Smoky jasmine rice, egg, carrot and spring onion, a spoon of XO on request.", props: ["spring", "garlic", "chilli", "ginger"] },
    hakka:      { name: "Hakka Noodles", cn: "客家炒面", cat: "noodles", price: 445, veg: true, img: "d-hakka",
                  desc: "Thin egg noodles tossed hard with chilli, cabbage and spring onion.", props: ["chilli", "spring", "garlic", "pepper"] },
    noodlepan:  { name: "Sesame Chilli Noodles", cn: "麻酱面", cat: "noodles", price: 475, veg: true, img: "d-noodlepan",
                  desc: "Chilli oil, sesame paste and toasted seeds over fresh noodles." },
    udon:       { name: "Thick Noodle Soup", cn: "粗面汤", cat: "noodles", price: 595, veg: false, img: "d-udon",
                  desc: "Hand-cut noodles, mushrooms, soft egg and fish cake in a clear broth." },
    ramen:      { name: "Braised Pork Noodle Soup", cn: "红烧肉面", cat: "noodles", price: 695, veg: false, img: "d-ramen",
                  desc: "Slow-braised pork, soy eggs and greens in a rich bone broth." },
    laksa:      { name: "Coconut Chilli Noodles", cn: "椰汁辣面", cat: "noodles", price: 645, veg: false, img: "d-laksa",
                  desc: "Coconut and chilli broth, sliced chicken, pickled onion and lime." },
    dessert:    { name: "Coconut Panna Cotta", cn: "椰奶冻", cat: "sweet", price: 345, veg: true, img: "d-dessert",
                  desc: "Silky coconut cream set in a jar, fresh strawberries on top." }
  },



  tableTabs: [
    ["start", "To start"], ["wok", "From the wok"], ["noodles", "Noodles & rice"], ["sweet", "Something sweet"]
  ],

  combos: [
    { tag: "Chef's pick", name: "Dim Sum Party Box", items: "4 baskets · 2 teas · for 2", img: "d-dimsum", cat: "Steamer", reviews: "3.8K", rating: 4.9, old: 2180, price: 1690 },
    { tag: "Signature", name: "Noodle Bar for Two", items: "2 noodle soups · rolls · 2 teas", img: "d-prawnnoodle", cat: "Noodles", reviews: "2.1K", rating: 4.8, old: 2290, price: 1790 },
    { tag: "Date night", name: "Wok & Spritz for Two", items: "2 wok mains · noodles · 2 spritz", img: "d-kungpao", cat: "Wok", reviews: "1.6K", rating: 4.8, old: 2690, price: 2190 },
    { tag: "Group", name: "Sunset Table for Six", items: "Sharing menu for 6 · terrace seating", img: "t-long", cat: "Sharing", reviews: "940", rating: 5.0, old: 8900, price: 6990 }
  ],

  dining: [
    ["Dim Sum", "Folded by hand, eighteen pleats a dumpling.", "t-dimsum"],
    ["The Wok Station", "Six burners, one roar, wok hei in every plate.", "t-chef"],
    ["Hand-Pulled Noodles", "Stretched to order, slapped on the steel bench.", "t-noodles"],
    ["Sichuan Pantry", "Chillies, peppercorns and black vinegar we bring in ourselves.", "t-chilli"],
    ["Dumpling Bar", "Sit at the counter and watch them fold.", "t-dumplings"],
    ["The Bar", "Tea-infused cocktails and a long list of baijiu.", "t-bar"],
    ["Tea Cocktails", "Oolong, jasmine and pu-erh, shaken not steeped.", "c-4"],
    ["Long Tables", "Big tables for big families and bigger birthdays.", "t-long"],
    ["Sea Terrace", "Front row to the sunset, lanterns after dark.", "t-terrace"]
  ],

  menuChapters: [
    { name: "Dim Sum", cn: "点心", note: "Folded by hand every morning, steamed to order", img: "w-dimsum",
      items: [["Truffle Xiao Long Bao", "小笼包", 595, 0], ["Pork & Ginger Dumplings", "饺子", 495, 0], ["Crystal Prawn Har Gow", "虾饺", 545, 0], ["Jade Spinach Dumplings", "翡翠饺", 425, 1], ["Rainbow Rice Paper Rolls", "米纸卷", 395, 1], ["Golden Pot Stickers", "锅贴", 445, 0]] },
    { name: "From the Wok", cn: "镬气", note: "Seared hard over a roaring flame", img: "d-kungpao",
      items: [["Chilli Garlic Prawn Noodles", "蒜蓉虾面", 795, 0], ["Orange Peel Chicken", "陈皮鸡", 695, 0], ["Sichuan Chilli Broth", "麻辣汤", 745, 0], ["Glass Noodle Stir-Fry", "炒粉丝", 545, 1], ["Mapo Tofu", "麻婆豆腐", 525, 1], ["Garlic Greens", "蒜蓉青菜", 445, 1]] },
    { name: "Roast", cn: "烧味", note: "Hung, lacquered and roasted over lychee wood", img: "w-chef",
      items: [["Lacquered Roast Duck, half", "烧鸭", 1450, 0], ["Char Siu Pork", "叉烧", 795, 0], ["Crispy Pork Belly", "烧肉", 745, 0], ["Soy Poached Chicken", "豉油鸡", 695, 0], ["Roast Duck Fried Rice", "鸭肉炒饭", 625, 0], ["Glazed King Oyster Mushroom", "烧杏鲍菇", 545, 1]] },
    { name: "Noodles & Rice", cn: "面饭", note: "Pulled, wok-tossed and steamed to order", img: "t-noodles",
      items: [["Hakka Noodles", "客家炒面", 445, 1], ["Sesame Chilli Noodles", "麻酱面", 475, 1], ["Wok Fried Rice", "炒饭", 495, 1], ["Prawn Fried Rice", "虾仁炒饭", 575, 0], ["Beef Ho Fun", "干炒牛河", 695, 0], ["Steamed Jasmine Rice", "白饭", 195, 1]] },
    { name: "Soups", cn: "汤面", note: "Broths simmered overnight", img: "d-ramen",
      items: [["Prawn Noodle Soup", "虾汤面", 645, 0], ["Braised Pork Noodle Soup", "红烧肉面", 695, 0], ["Coconut Chilli Noodles", "椰汁辣面", 645, 0], ["Thick Noodle Soup", "粗面汤", 595, 0], ["Hot & Sour Soup", "酸辣汤", 345, 1]] },
    { name: "Bar & Tea", cn: "酒茶", note: "Tea-infused cocktails and gongfu tea", img: "c-4",
      items: [["Oolong Fashioned", "乌龙古典", 795, 1], ["Golden Fig Negroni", "无花果尼格罗尼", 745, 1], ["Sichuan Rita", "川味玛格丽特", 695, 1], ["Lychee Mojito", "荔枝莫吉托", 645, 1], ["Iron Goddess Oolong, pot", "铁观音", 345, 1], ["Aged Pu-erh, pot", "普洱", 395, 1]] },
    { name: "Tasting", cn: "品鉴", note: "Seven courses, the chef's choice", img: "w-dining",
      items: [["Jade Tide Tasting, per guest", "品鉴菜单", 2950, 0], ["Vegetarian Tasting, per guest", "素食品鉴", 2450, 1], ["Tea pairing", "配茶", 950, 1], ["Cocktail pairing", "配酒", 1450, 1]] }
  ],

  cocktails: [
    ["Oolong Fashioned", "Oolong bourbon, demerara, orange", "c-1"],
    ["Jasmine Berry Smash", "Jasmine gin, berries, lemon", "c-2"],
    ["Blackberry Baijiu Sour", "Baijiu, blackberry, dried lime", "c-3"],
    ["Golden Fig Negroni", "Fig gin, Campari, rosemary", "c-4"],
    ["Yuzu Tea Highball", "Whisky, yuzu, cold-brew tea", "c-5"],
    ["Sichuan Rita", "Tequila, lime, Sichuan pepper salt", "c-6"],
    ["Ginger Mule", "Vodka, fresh ginger, mint, copper mug", "c-7"],
    ["Lychee Mojito", "Rum, lychee, mint, soda", "c-8"]
  ],

  offers: [
    { kicker: "Saturday & Sunday", title: "Dim sum brunch feast", text: "Hand-folded dim sum and bottomless jasmine tea before 2 PM.", cta: "Book brunch", img: "d-dimsum", badge: "30%" },
    { kicker: "Today's", title: "Special wok menu", text: "Five plates the chef is cooking today only. Ask your server.", cta: "See today's menu", img: "d-kungpao" },
    { kicker: "Every day 5–7 PM", title: "Happy hour", text: "Two tea-infused cocktails for the price of one, on the sea terrace.", cta: "Reserve the terrace", img: "c-2", badge: "1+1" },
    { kicker: "Every Wednesday", title: "Noodle night", text: "Any noodle soup with a pot of oolong for ₹595.", cta: "Book Wednesday", img: "d-ramen" }
  ],

  nights: [
    { day: "Friday", title: "Neon Fridays", cat: "Party", text: "House DJ, neon cocktails and the dumpling bar open late.", img: "n-1" },
    { day: "Thursday", title: "Bartender's Choice", cat: "Tasting", text: "Tell us a mood, get a cocktail made for it.", img: "n-2" },
    { day: "Any day", title: "Book the Bar", cat: "Private", text: "Take over the bar for up to 40 guests.", img: "n-3" },
    { day: "Sunday", title: "Sunset Sessions", cat: "Sundowner", text: "Spritzes and small plates as the sun drops into the sea.", img: "n-4" },
    { day: "Daily", title: "After Work", cat: "Happy hour", text: "5 to 7 PM: two cocktails for one and half-price dumpling baskets.", img: "n-5" },
    { day: "Sunday", title: "Slow Sundays", cat: "Brunch", text: "Long-table brunch, bottomless tea, kids eat free.", img: "n-6" },
    { day: "Wednesday", title: "Red Room", cat: "The lounge", text: "Low lights, baijiu flights and vinyl all night.", img: "n-7" },
    { day: "Saturday", title: "Live Sets", cat: "Music", text: "Live jazz and soul at the bar from 8:30 PM.", img: "n-8" }
  ],

  zones: [
    ["Bar counter", "Watch the bartenders work", "w-bar"],
    ["Lounge", "Low sofas, quiet corners", "w-lounge"],
    ["Dining room", "Round tables under the lanterns", "w-dining"],
    ["Sea terrace", "Front row to the sunset", "w-terrace"]
  ]
};
