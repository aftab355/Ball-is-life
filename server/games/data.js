'use strict';

// [category, wordA, wordB] — one side is given to the crew, the other to the imposter.
const WORD_PAIRS = [
  ['Food', 'Pizza', 'Burger'], ['Food', 'Sushi', 'Tacos'], ['Food', 'Pancakes', 'Waffles'],
  ['Food', 'Ice cream', 'Frozen yogurt'], ['Food', 'Spaghetti', 'Ramen'], ['Food', 'Croissant', 'Bagel'],
  ['Drinks', 'Coffee', 'Tea'], ['Drinks', 'Lemonade', 'Orange juice'], ['Drinks', 'Milkshake', 'Smoothie'],
  ['Animals', 'Lion', 'Tiger'], ['Animals', 'Dolphin', 'Shark'], ['Animals', 'Owl', 'Eagle'],
  ['Animals', 'Rabbit', 'Hamster'], ['Animals', 'Horse', 'Zebra'], ['Animals', 'Penguin', 'Seal'],
  ['Places', 'Beach', 'Lake'], ['Places', 'Library', 'Bookstore'], ['Places', 'Hospital', 'Pharmacy'],
  ['Places', 'Airport', 'Train station'], ['Places', 'Cinema', 'Theater'], ['Places', 'Gym', 'Park'],
  ['Sports', 'Basketball', 'Volleyball'], ['Sports', 'Soccer', 'Rugby'], ['Sports', 'Tennis', 'Badminton'],
  ['Sports', 'Skiing', 'Snowboarding'], ['Sports', 'Boxing', 'Wrestling'], ['Sports', 'Golf', 'Mini golf'],
  ['Objects', 'Pillow', 'Blanket'], ['Objects', 'Umbrella', 'Raincoat'], ['Objects', 'Guitar', 'Violin'],
  ['Objects', 'Laptop', 'Tablet'], ['Objects', 'Toothbrush', 'Hairbrush'], ['Objects', 'Candle', 'Flashlight'],
  ['Jobs', 'Doctor', 'Nurse'], ['Jobs', 'Chef', 'Baker'], ['Jobs', 'Pilot', 'Astronaut'],
  ['Jobs', 'Teacher', 'Librarian'], ['Jobs', 'Firefighter', 'Police officer'],
  ['Nature', 'Volcano', 'Mountain'], ['Nature', 'Rain', 'Snow'], ['Nature', 'Sunrise', 'Sunset'],
  ['Nature', 'Desert', 'Savanna'], ['Events', 'Wedding', 'Birthday party'], ['Events', 'Concert', 'Festival'],
  ['Transport', 'Bicycle', 'Scooter'], ['Transport', 'Submarine', 'Ship'], ['Transport', 'Helicopter', 'Airplane'],
];

const LOCATIONS = [
  { name: 'Airplane', roles: ['Pilot', 'Flight attendant', 'Passenger in first class', 'Air marshal', 'Nervous flyer', 'Mechanic'] },
  { name: 'Bank', roles: ['Teller', 'Security guard', 'Manager', 'Customer', 'Armored car driver', 'Robber'] },
  { name: 'Beach', roles: ['Lifeguard', 'Surfer', 'Ice cream seller', 'Tourist', 'Kid building sandcastles', 'Photographer'] },
  { name: 'Casino', roles: ['Dealer', 'High roller', 'Bouncer', 'Bartender', 'Card counter', 'Manager'] },
  { name: 'Circus', roles: ['Acrobat', 'Clown', 'Lion tamer', 'Juggler', 'Spectator', 'Magician'] },
  { name: 'Cruise ship', roles: ['Captain', 'Cook', 'Rich passenger', 'Entertainer', 'Bartender', 'Deckhand'] },
  { name: 'Hospital', roles: ['Surgeon', 'Nurse', 'Patient', 'Receptionist', 'Intern', 'Visitor'] },
  { name: 'Hotel', roles: ['Receptionist', 'Bellhop', 'Housekeeper', 'Guest', 'Manager', 'Chef'] },
  { name: 'Movie studio', roles: ['Director', 'Actor', 'Stunt double', 'Camera operator', 'Makeup artist', 'Extra'] },
  { name: 'Museum', roles: ['Curator', 'Tour guide', 'Security guard', 'Student on a field trip', 'Art thief', 'Tourist'] },
  { name: 'Police station', roles: ['Detective', 'Officer', 'Suspect', 'Lawyer', 'Witness', 'Journalist'] },
  { name: 'Restaurant', roles: ['Chef', 'Waiter', 'Food critic', 'Dishwasher', 'Couple on a date', 'Host'] },
  { name: 'School', roles: ['Teacher', 'Principal', 'Student', 'Janitor', 'Lunch lady', 'Coach'] },
  { name: 'Space station', roles: ['Commander', 'Engineer', 'Scientist', 'Space tourist', 'Doctor', 'Alien'] },
  { name: 'Submarine', roles: ['Captain', 'Sonar operator', 'Cook', 'Engineer', 'Navigator', 'Sailor'] },
  { name: 'Supermarket', roles: ['Cashier', 'Shopper', 'Stock clerk', 'Butcher', 'Manager', 'Security guard'] },
  { name: 'Theater', roles: ['Actor', 'Director', 'Prompter', 'Audience member', 'Ticket seller', 'Lighting tech'] },
  { name: 'University', roles: ['Professor', 'Student', 'Dean', 'Librarian', 'Researcher', 'Cafeteria worker'] },
  { name: 'Zoo', roles: ['Zookeeper', 'Veterinarian', 'Visitor', 'Tour guide', 'Photographer', 'Kid'] },
  { name: 'Pirate ship', roles: ['Captain', 'First mate', 'Cook', 'Prisoner', 'Lookout', 'Cannoneer'] },
  { name: 'Train', roles: ['Conductor', 'Engineer', 'Passenger', 'Ticket inspector', 'Food cart vendor', 'Stowaway'] },
  { name: 'Wedding', roles: ['Bride', 'Groom', 'Best man', 'Officiant', 'Photographer', 'Uninvited guest'] },
  { name: 'Ski resort', roles: ['Ski instructor', 'Lift operator', 'Beginner skier', 'Snowboarder', 'Medic', 'Hotel owner'] },
  { name: 'Military base', roles: ['General', 'Soldier', 'Medic', 'Engineer', 'Cook', 'Recruit'] },
];

const MOST_LIKELY_PROMPTS = [
  'become famous', 'survive a zombie apocalypse', 'forget their own birthday', 'get lost in their own city',
  'win the lottery and lose the ticket', 'cry during a movie', 'start a business', 'adopt ten cats',
  'become a millionaire', 'eat something off the floor', 'talk their way out of a speeding ticket',
  'show up late to their own wedding', 'go viral online', 'travel to space', 'laugh at the worst moment',
  'fall asleep at a party', 'become a reality TV star', 'win an argument with a teacher', 'move to another country on a whim',
  'trip over nothing', 'binge an entire series in one day', 'become president', 'get a tattoo they regret',
  'survive alone in the wilderness', 'befriend a stranger on the bus', 'accidentally text the wrong person',
  'still be awake at 4 a.m.', 'write a best-selling book', 'join a cult by accident', 'cook a five-course meal',
  'lose their phone while holding it', 'become a professional athlete', 'eat dessert first', 'run a marathon',
  'get kicked out of a library', 'spend all their money in one day', 'have a secret talent', 'give the best advice',
  'sing karaoke without being asked', 'know all the gossip',
];

// Mind Reader: a scale with two ends. The psychic gives a clue for a hidden point on it.
const SPECTRUMS = [
  ['Cold', 'Hot'], ['Useless', 'Useful'], ['Underrated', 'Overrated'], ['Terrible pizza topping', 'Perfect pizza topping'],
  ['Normal pet', 'Weird pet'], ['Easy to spell', 'Hard to spell'], ['Smells bad', 'Smells amazing'], ['Snack', 'Full meal'],
  ['Villain', 'Hero'], ['Boring job', 'Dream job'], ['Mildly annoying', 'Makes me furious'], ['Cheap', 'Expensive'],
  ['For kids', 'For adults'], ['Sad song', 'Happy song'], ['Forgettable', 'Iconic'], ['Unhealthy', 'Healthy'],
  ['Needs no skill', 'Needs huge skill'], ['Ugly', 'Beautiful'], ['Bad superpower', 'Great superpower'],
  ['Quiet', 'Loud'], ['Tiny', 'Enormous'], ['Old-fashioned', 'Futuristic'], ['Bad first date', 'Great first date'],
  ['Relaxing', 'Stressful'], ['Overpriced', 'Bargain'], ['Soft', 'Hard'], ['Safe', 'Dangerous'],
  ['Bad gift', 'Great gift'], ['Fact', 'Opinion'], ['Lazy', 'Productive'], ['Cringe', 'Cool'],
  ['Short-lived fad', 'Here forever'], ['Rare', 'Common'], ['Boring movie', 'Edge-of-your-seat movie'],
  ['Easy to draw', 'Hard to draw'], ['Bad breakfast', 'Perfect breakfast'], ['Polite', 'Rude'],
  ['Fake', 'Real'], ['Hated food', 'Loved food'], ['Wet', 'Dry'], ['Normal hobby', 'Strange hobby'],
  ['Sport', 'Not a sport'], ['Introvert activity', 'Extrovert activity'], ['Smart', 'Dumb'],
  ['Worst holiday', 'Best holiday'], ['Weak animal', 'Strong animal'], ['Calm', 'Chaotic'],
  ['Basic', 'Fancy'], ['Bad smell to have on a bus', 'Fine smell to have on a bus'], ['Plain', 'Spicy'],
];

module.exports = { WORD_PAIRS, LOCATIONS, MOST_LIKELY_PROMPTS, SPECTRUMS };
