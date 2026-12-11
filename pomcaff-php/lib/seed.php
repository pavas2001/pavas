<?php
// Starting content written by AI so the site is not empty on day one. Every row is marked
// sample = 1 and shown with a "Sample" tag. These cafés are fictional.
// Set seed_samples => false in config.php to remove them.
declare(strict_types=1);

const SAMPLE_CAFES = [
    ['key' => 'brew', 'name' => 'Brew & Bloom', 'type' => 'cafe', 'area' => 'Koramangala', 'city' => 'Bengaluru', 'photo' => '/img/cafe-interior.jpg', 'rating' => 4.6, 'about' => 'Slow coffee, sunny window seats and fresh bakes every morning.'],
    ['key' => 'tandoor', 'name' => 'Tandoor Terrace', 'type' => 'resto', 'area' => 'Connaught Place', 'city' => 'New Delhi', 'photo' => '/img/resto-terrace.jpg', 'rating' => 4.4, 'about' => 'Rooftop resto-café with smoky tikkas, biryani and city views.'],
    ['key' => 'crumb', 'name' => 'Crumb Theory', 'type' => 'bakery', 'area' => 'Bandra West', 'city' => 'Mumbai', 'photo' => '/img/cafe-counter.jpg', 'rating' => 4.7, 'about' => 'Butter croissants, celebration cakes and a very good cold brew.'],
    ['key' => 'palms', 'name' => 'The Palms Hotel', 'type' => 'hotel', 'area' => 'Candolim', 'city' => 'Goa', 'photo' => '/img/hotel-pool.jpg', 'rating' => 4.5, 'about' => 'Poolside dining, sundowner mocktails and weekend brunch.'],
    ['key' => 'bean', 'name' => 'Bean Street', 'type' => 'cafe', 'area' => 'Park Street', 'city' => 'Kolkata', 'photo' => '/img/street-cafe.jpg', 'rating' => 4.3, 'about' => 'Pavement tables, strong filter coffee and all-day breakfast.'],
    ['key' => 'saffron', 'name' => 'Saffron Table', 'type' => 'resto', 'area' => 'Jubilee Hills', 'city' => 'Hyderabad', 'photo' => '/img/resto-interior.jpg', 'rating' => 4.6, 'about' => 'Family dining with dum biryani, curries and a dessert counter.'],
    ['key' => 'study', 'name' => 'Chapter One Café', 'type' => 'cafe', 'area' => 'FC Road', 'city' => 'Pune', 'photo' => '/img/cafe-study.jpg', 'rating' => 4.4, 'about' => 'Quiet corners, fast Wi-Fi and bottomless coffee for long study days.'],
    ['key' => 'lumen', 'name' => 'Lumen Grand', 'type' => 'hotel', 'area' => 'MG Road', 'city' => 'Bengaluru', 'photo' => '/img/hotel-night.jpg', 'rating' => 4.8, 'about' => 'City hotel with a fine-dining restaurant and late-night dessert bar.'],
];
// [cafe, kind, title, description, badge, unit, items, price, original, photo, terms]
const SAMPLE_OFFERS = [
    ['brew', 'combo', 'Morning ritual', 'A creamy latte with a flaky butter croissant, warm from the oven.', '₹199', 'COMBO', 'Latte + Butter croissant', 199, 290, '/img/latte.jpg', 'Till 11 am. Dine-in or takeaway.'],
    ['brew', 'coupon', '20% off your bill', 'Twenty percent off anything on the menu, any time of day.', '20%', 'OFF', '', null, null, '/img/coffee-cheers.jpg', 'Minimum bill ₹400. One use per person.'],
    ['tandoor', 'combo', 'Tikka & biryani feast', 'Paneer tikka, a full plate of biryani and a cooling lime soda.', '₹449', 'COMBO', 'Paneer tikka + Veg biryani + Lime soda', 449, 640, '/img/biryani.jpg', 'Serves one hungry person. Dine-in only.'],
    ['tandoor', 'coupon', '₹150 off dinner', 'Flat ₹150 off when dinner for two goes over ₹1,000.', '₹150', 'OFF', '', null, null, '/img/paneer-tikka.jpg', 'After 7 pm. Bill above ₹1,000.'],
    ['crumb', 'combo', 'Cake & cold brew', 'A slice of chocolate cake with our 18-hour cold brew.', '₹249', 'COMBO', 'Chocolate cake slice + Cold brew', 249, 360, '/img/chocolate-cake.jpg', 'While stocks last each day.'],
    ['crumb', 'coupon', 'Free donut', 'Buy any coffee and pick a glazed donut on the house.', 'FREE', 'DONUT', '', null, null, '/img/donuts.jpg', 'With any coffee. One per visit.'],
    ['palms', 'combo', 'Poolside sundowner', 'Two mocktails and a big sharing platter by the pool at sunset.', '₹699', 'FOR 2', 'Two mocktails + Sharing platter', 699, 1100, '/img/mocktails.jpg', '5–8 pm daily. Pool access for diners.'],
    ['palms', 'coupon', '25% off Sunday brunch', 'A quarter off our big Sunday brunch spread.', '25%', 'OFF', '', null, null, '/img/breakfast.jpg', 'Sundays 10 am – 2 pm. Book ahead.'],
    ['bean', 'combo', 'All-day breakfast', 'Fluffy pancakes, a cold brew and fresh fruit.', '₹229', 'COMBO', 'Pancakes + Cold brew + Fruit', 229, 330, '/img/pancakes.jpg', 'All day, every day.'],
    ['bean', 'coupon', '1+1 on iced tea', 'Buy one iced tea and your friend gets one free.', '1+1', 'ICED TEA', '', null, null, '/img/iced-tea.jpg', 'Same flavour. Weekdays only.'],
    ['saffron', 'combo', 'Curry for two', 'Two curries, biryani, samosas and dessert, made for sharing.', '₹799', 'FOR 2', 'Two curries + Biryani + Samosas + Dessert', 799, 1150, '/img/curry.jpg', 'Dine-in. Lunch and dinner.'],
    ['saffron', 'coupon', '15% off family dinner', 'Fifteen percent off when four or more of you dine together.', '15%', 'OFF', '', null, null, '/img/fine-dining.jpg', 'Groups of 4+. Not on festival days.'],
    ['study', 'combo', 'Study fuel', 'A big iced latte and a grilled sandwich to keep you going.', '₹179', 'COMBO', 'Iced latte + Grilled sandwich', 179, 260, '/img/sandwich.jpg', 'Weekdays. Wi-Fi included.'],
    ['study', 'coupon', 'Student 10% off', 'Show any student ID for ten percent off, every visit.', '10%', 'OFF', '', null, null, '/img/barista.jpg', 'Valid student ID needed.'],
    ['lumen', 'combo', 'Date-night dessert', 'Two sundaes and two coffees at our late-night dessert bar.', '₹549', 'FOR 2', 'Two sundaes + Two coffees', 549, 800, '/img/sundae.jpg', '9 pm – midnight.'],
    ['lumen', 'coupon', '₹500 off fine dining', 'Flat ₹500 off the tasting menu at our signature restaurant.', '₹500', 'OFF', '', null, null, '/img/plates.jpg', 'Bill above ₹3,000. Book ahead.'],
    ['crumb', 'combo', 'Berry brunch box', 'French toast, berry cake slice and a latte.', '₹329', 'COMBO', 'French toast + Berry cake + Latte', 329, 470, '/img/french-toast.jpg', 'Weekends 9 am – 1 pm.'],
    ['tandoor', 'combo', 'Burger & soda', 'Our smash burger with fries and a fresh lime soda.', '₹259', 'COMBO', 'Burger + Fries + Lime soda', 259, 370, '/img/burger.jpg', 'Lunch hours.'],
];

// [cafe, name, description, offer price, usual price, photo]
const SAMPLE_ITEMS = [
    ['brew', 'Cappuccino', 'Double shot, silky milk foam.', 129, 160, '/img/latte.jpg'],
    ['brew', 'Butter croissant', 'Baked every morning.', 89, 120, '/img/croissant.jpg'],
    ['brew', 'Iced latte', 'Cold milk, espresso, lots of ice.', 149, 190, '/img/iced-latte.jpg'],
    ['tandoor', 'Paneer tikka', 'Smoky, from the tandoor.', 229, 290, '/img/paneer-tikka.jpg'],
    ['tandoor', 'Veg biryani', 'Dum-cooked, with raita.', 249, 320, '/img/biryani.jpg'],
    ['tandoor', 'Fresh lime soda', 'Sweet, salted or mixed.', 69, 90, '/img/lime-soda.jpg'],
    ['crumb', 'Chocolate cake slice', 'Dark chocolate, ganache.', 159, 199, '/img/chocolate-cake.jpg'],
    ['crumb', 'Glazed donut', 'Soft and fresh.', 69, 89, '/img/donuts.jpg'],
    ['crumb', 'Cold brew', 'Steeped for 18 hours.', 139, 180, '/img/cold-brew.jpg'],
    ['bean', 'Pancake stack', 'Maple syrup and butter.', 179, 230, '/img/pancakes.jpg'],
    ['bean', 'Iced tea', 'Lemon or peach.', 79, 110, '/img/iced-tea.jpg'],
    ['saffron', 'Samosa (2 pcs)', 'With mint chutney.', 49, 70, '/img/samosa.jpg'],
    ['saffron', 'Paneer butter masala', 'Rich tomato gravy.', 269, 330, '/img/curry.jpg'],
    ['study', 'Grilled sandwich', 'Veg and cheese.', 119, 150, '/img/sandwich.jpg'],
    ['palms', 'Mocktail', 'Ask for today’s flavour.', 149, 220, '/img/mocktails.jpg'],
    ['lumen', 'Hot fudge sundae', 'Vanilla, fudge, nuts.', 199, 260, '/img/sundae.jpg'],
];

function seed_samples(): void
{
    if (!cfg('seed_samples', true) || cfg('seed_samples') === '0') { run('DELETE FROM cafes WHERE sample = 1'); run('DELETE FROM draws WHERE sample = 1'); return; }
    if (is_file(DATA_DIR . '/samples-removed')) return; // admin removed them
    if (one('SELECT COUNT(*) n FROM cafes WHERE sample = 1')['n'] > 0) return;
    tx(function () {
        $ids = [];
        $t = now_ms() - 3 * 86400000;
        foreach (SAMPLE_CAFES as $c) {
            $ids[$c['key']] = run('INSERT INTO cafes (name, type, area, city, about, photo, rating, slug, hours, sample, created_at) VALUES (?,?,?,?,?,?,?,?,?,1,?)',
                [$c['name'], $c['type'], $c['area'], $c['city'], $c['about'], $c['photo'], $c['rating'], unique_slug($c['name']), '{"open":"08:00","close":"23:30","closed":[]}', $t]);
        }
        foreach (SAMPLE_OFFERS as [$cafe, $kind, $title, $desc, $badge, $unit, $items, $price, $orig, $photo, $terms]) {
            $t += 60000;
            run('INSERT INTO offers (cafe_id, kind, title, description, badge, unit, items, price, original_price, terms, photo, sample, ai, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,1,1,?)',
                [$ids[$cafe], $kind, $title, $desc, $badge, $unit, $items, $price, $orig, $terms, $photo, $t]);
        }
        foreach (SAMPLE_ITEMS as [$cafe, $name, $desc, $price, $orig, $photo]) {
            run('INSERT INTO menu_items (cafe_id, name, description, price, original_price, photo, sample, created_at) VALUES (?,?,?,?,?,?,1,?)', [$ids[$cafe], $name, $desc, $price, $orig, $photo, $t]);
        }
        migrate_vouchers(db()); // fill in the voucher discounts from the badges
        // Every coupon has an end date; a won code lasts 7 days.
        run("UPDATE offers SET valid_until = ?, valid_days = 7 WHERE sample = 1 AND kind = 'coupon'", [gmdate('Y-m-d', time() + 19800 + 60 * 86400)]);
    });
}
