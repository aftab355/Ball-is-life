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
  ['Food', 'Burrito', 'Sandwich'], ['Food', 'Fries', 'Onion rings'], ['Food', 'Cereal', 'Oatmeal'], ['Food', 'Popcorn', 'Chips'],
  ['Food', 'Cheesecake', 'Brownie'], ['Food', 'Hot dog', 'Kebab'], ['Drinks', 'Energy drink', 'Soda'], ['Drinks', 'Hot chocolate', 'Latte'],
  ['Entertainment', 'Horror movie', 'Thriller'], ['Entertainment', 'Cartoon', 'Anime'], ['Entertainment', 'Video game', 'Board game'],
  ['Entertainment', 'Sitcom', 'Reality show'], ['Entertainment', 'Superhero', 'Supervillain'], ['Entertainment', 'Magician', 'Comedian'],
  ['Entertainment', 'Karaoke', 'Talent show'], ['Entertainment', 'Theme park', 'Water park'], ['Entertainment', 'Escape room', 'Haunted house'],
  ['Entertainment', 'Podcast', 'Radio show'], ['Entertainment', 'Rap', 'Rock'], ['Entertainment', 'Meme', 'GIF'],
  ['Entertainment', 'Influencer', 'Celebrity'], ['Entertainment', 'Selfie', 'Group photo'], ['Entertainment', 'Movie trailer', 'Movie poster'],
  ['Entertainment', 'Stand-up comedy', 'Improv'], ['Entertainment', 'Livestream', 'Vlog'], ['Entertainment', 'Bowling', 'Arcade'],
  ['Dating', 'First date', 'Blind date'], ['Dating', 'Crush', 'Ex'], ['Dating', 'Wedding', 'Engagement'], ['Dating', 'Honeymoon', 'Anniversary'],
  ['Dating', 'Love letter', 'Long text message'], ['Dating', 'Flirting', 'Teasing'], ['Dating', 'Dinner date', 'Picnic date'],
  ['Dating', 'Dating app', 'Speed dating'], ['Dating', 'Breakup', 'Divorce'], ['Dating', 'Roses', 'Chocolates'],
  ['Dating', 'Red flag', 'The ick'], ['Dating', 'Ghosting', 'Leaving on read'], ['Dating', 'Meeting the parents', 'Meeting the friends'],
  ['Dating', 'Situationship', 'Talking stage'], ['Dating', 'Jealousy', 'Overthinking'], ['Dating', 'Matching outfits', 'Couple tattoo'],
];

// Imposter word packs, built from the categories above.
const IMPOSTER_PACKS = {
  mixed: { label: 'Mixed (everything but dating)', categories: null },
  food: { label: 'Food & drinks', categories: ['Food', 'Drinks'] },
  animals: { label: 'Animals & nature', categories: ['Animals', 'Nature'] },
  places: { label: 'Places & travel', categories: ['Places', 'Transport', 'Events'] },
  everyday: { label: 'Everyday life', categories: ['Objects', 'Jobs', 'Sports'] },
  entertainment: { label: 'Entertainment', categories: ['Entertainment'] },
  dating: { label: 'Dating & drama (PG-13)', categories: ['Dating'] },
};
function packPairs(pack) {
  const def = IMPOSTER_PACKS[pack] || IMPOSTER_PACKS.mixed;
  return WORD_PAIRS.filter(([cat]) => (def.categories ? def.categories.includes(cat) : cat !== 'Dating'));
}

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

// Question Swap: [crew question, imposter question]. Answers to both should look alike at a glance.
const QUESTION_PAIRS = [
  ['How many hours of sleep do you need to function?', 'How many hours could you go without your phone?'],
  ['Who in this room would survive longest in the wild?', 'Who in this room is the best cook?'],
  ["What's your go-to karaoke song?", "What song is stuck in your head right now?"],
  ['How many cups of coffee or tea do you drink a day?', 'How many times a day do you open the fridge?'],
  ["What's the best age to get married?", 'At what age do you want to retire?'],
  ['What would you name a pet goldfish?', 'What would you name a boat?'],
  ['Where would you go on your dream holiday?', 'Where would you hide in a zombie apocalypse?'],
  ['How much would you pay for a really good sandwich?', 'How much would you pay for a concert ticket?'],
  ['What food could you eat every single day?', 'What food would you bring to a picnic?'],
  ["What's the worst household chore?", "What's the most satisfying household chore?"],
  ['Rate pineapple on pizza out of 10.', 'Rate your own cooking out of 10.'],
  ['How many countries have you visited?', 'How many pairs of shoes do you own?'],
  ["What's the first thing you'd buy if you won the lottery?", "What's the last thing you bought online?"],
  ['What animal would you be?', 'What animal are you most scared of?'],
  ['Who here would you call if you got arrested?', 'Who here gives the best advice?'],
  ['What time do you usually go to bed?', 'What time would you wake up on a perfect day?'],
  ['How long could you survive without the internet?', 'How long can you hold your breath?'],
  ["What's your idea of a perfect first date?", "What's the worst place for a first date?"],
  ['What would your last meal be?', "What's the weirdest thing you've ever eaten?"],
  ['Which superpower would you choose?', 'Which superpower would be the most useless?'],
  ["What's the best movie of all time?", "What movie made you cry?"],
  ['How many kids do you want?', 'How many pets do you want?'],
  ["What's the most you'd spend on a haircut?", "What's the most you'd spend on a pair of sneakers?"],
  ["What's your most-used emoji?", 'Which emoji describes your week?'],
  ['Who in this room is most likely to become famous?', 'Who in this room is most likely to get lost?'],
  ["What's the best city to live in?", "What's the worst place you've been on holiday?"],
  ["What's a skill everyone should learn?", "What's a skill you wish you had?"],
  ["What's the best season of the year?", "What's the best season for a wedding?"],
  ["What's the best fast-food meal?", "What's the best late-night snack?"],
  ['How many times have you been on a plane?', 'How many times have you cried this year?'],
  ['What job would you be terrible at?', 'What job did you want as a kid?'],
  ["What's a smell you love?", "What's a smell that reminds you of childhood?"],
  ['Which decade had the best music?', 'Which decade had the best fashion?'],
  ['How old do you feel inside?', 'How old were you when you had your first crush?'],
  ["What's your guilty-pleasure TV show?", 'What show could you rewatch forever?'],
  ['Who here would win an arm-wrestling match?', 'Who here would win a dance battle?'],
  ["What's the best sport to watch?", "What's the hardest sport to play?"],
  ['How many unread messages do you have right now?', 'How many apps are on your phone?'],
  ['What would you name your band?', 'What would you name your restaurant?'],
  ["What's the most overrated food?", "What food do you secretly love that others hate?"],
];

// Remember When?: fake shared memories. "@player" picks a random player's name.
// The imposter's version differs on two of the four details.
const MEMORIES = [
  { title: 'The road trip', setup: 'Last summer you all went on a road trip to the coast.', details: [
    ['The car', ['a bright pink van', 'a tiny two-door car', 'a borrowed limo', 'an old school bus']],
    ['Who was driving', '@player'],
    ['Where it broke down', ['in the middle of a desert', 'outside a fast-food place', 'on a bridge', 'inside a car wash']],
    ['Where you slept that night', ['at a gas station', "at a stranger's farm", 'squashed in the car', 'in a fancy hotel lobby']] ] },
  { title: 'The surprise party', setup: 'You all threw a surprise birthday party that went completely wrong.', details: [
    ['Whose party it was', '@player'],
    ['What went wrong', ['the cake caught fire', 'they walked in an hour early', 'the neighbours called the police', 'the dog ate the cake']],
    ['Where it was held', ['at a bowling alley', 'on a rooftop', "in someone's garage", 'at a karaoke bar']],
    ['The present', ['a live goldfish', 'a framed photo of everyone', 'a giant teddy bear', 'concert tickets']] ] },
  { title: 'The camping trip', setup: 'Remember the camping trip in the woods?', details: [
    ['Who forgot the tent', '@player'],
    ['The wildlife', ['a raccoon stole the snacks', 'a deer walked right past', 'an owl hooted all night', 'there was a snake in the cooler']],
    ['The weather', ['a huge thunderstorm', 'freezing cold', 'boiling hot', 'thick fog']],
    ['Dinner', ['burnt hot dogs', 'instant noodles', 'a fish someone caught', 'just marshmallows']] ] },
  { title: 'The holiday abroad', setup: 'The group holiday abroad that everyone still talks about.', details: [
    ['The country', ['Italy', 'Japan', 'Mexico', 'Greece']],
    ['Who lost their passport', '@player'],
    ['The hotel', ['had no hot water', 'was next to a nightclub', 'had a pool on the roof', 'turned out to be a hostel']],
    ['The best day', ['a boat trip', 'a cooking class', 'getting lost in a market', 'a day at a theme park']] ] },
  { title: 'The talent show', setup: 'The talent show you all entered as a group.', details: [
    ['Your act', ['a dance routine', 'a magic show', 'a band', 'a comedy sketch']],
    ['Who froze on stage', '@player'],
    ['What went wrong', ['the music cut out', 'someone fell off the stage', 'the curtain came down early', 'the microphone squealed']],
    ['How you placed', ['second place', 'a participation sticker', 'the audience award', 'disqualified']] ] },
  { title: 'The concert', setup: 'The concert you all went to together.', details: [
    ['Where you stood', ['right at the front', 'way at the back', "on someone's shoulders", 'in the VIP area somehow']],
    ['Who got pulled up on stage', '@player'],
    ['The weather', ['pouring rain', 'a heatwave', 'it was indoors', 'freezing wind']],
    ['Getting home', ['you missed the last train', 'you walked for two hours', 'a stranger gave you a lift', 'you slept at the station']] ] },
  { title: 'The wedding', setup: 'That wedding you all went to.', details: [
    ['Whose wedding it was', ["@player's cousin"]],
    ['What went wrong', ['the groom was late', 'the cake fell over', 'someone objected', 'it poured with rain']],
    ['Who caught the bouquet', '@player'],
    ['The dance floor', ['a huge conga line', 'a dance-off', 'the DJ played one song all night', 'everyone did the chicken dance']] ] },
  { title: 'The "haunted" house', setup: 'The night you all explored that "haunted" house.', details: [
    ['Who screamed first', '@player'],
    ['What you heard', ['footsteps upstairs', 'a piano playing', 'a phone ringing', 'someone laughing']],
    ['Where you hid', ['in a wardrobe', 'under the stairs', 'in the bathtub', 'back in the car']],
    ['The "ghost" was', ['a cat', 'the neighbour', 'just the wind', 'never explained']] ] },
  { title: 'The game night', setup: 'The game night that nearly ended friendships.', details: [
    ['The game', ['a board game', 'a card game', 'charades', 'a video game tournament']],
    ['Who flipped the table', '@player'],
    ['The snacks', ['homemade pizza', 'a giant bowl of popcorn', 'very spicy wings', 'a cake nobody liked']],
    ['How it ended', ['the power went out', 'the neighbours complained', 'someone was caught cheating', 'it was 5 a.m.']] ] },
  { title: 'The beach day', setup: 'That beach day.', details: [
    ['Who got sunburnt', '@player'],
    ['What got lost', ['the sandwiches, to a seagull', "someone's flip-flops", 'the umbrella, in the wind', 'a phone, in the sea']],
    ['What you did', ['built a giant sandcastle', 'played volleyball', 'buried someone in the sand', 'went jet-skiing']],
    ['How it ended', ['with a bonfire', 'rained out', 'with ice cream', 'with a jellyfish sting']] ] },
  { title: 'The dinner party', setup: 'When you all tried to cook a fancy dinner together.', details: [
    ['The dish', ['lasagna', 'sushi', 'a roast chicken', 'homemade burgers']],
    ['Who set off the smoke alarm', '@player'],
    ['The secret ingredient', ['way too much garlic', 'chocolate', 'chili peppers', 'ketchup']],
    ['What you ended up doing', ['ordering pizza', 'eating it anyway', 'feeding it to the dog', 'going out for kebabs']] ] },
  { title: 'The theme park', setup: 'The day you all went to the theme park.', details: [
    ['The ride you queued for', ['a giant roller coaster', 'the log flume', 'the ghost train', 'the drop tower']],
    ['Who was sick afterwards', '@player'],
    ['The disaster', ['the ride got stuck at the top', 'the group got split up', 'someone lost the car keys', 'a three-hour queue']],
    ['The souvenir', ['matching hats', 'the ride photo', 'a giant stuffed animal', 'a fridge magnet']] ] },
];

module.exports = { WORD_PAIRS, IMPOSTER_PACKS, packPairs, LOCATIONS, MOST_LIKELY_PROMPTS, SPECTRUMS, QUESTION_PAIRS, MEMORIES };
