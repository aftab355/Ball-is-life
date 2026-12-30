// The 6ix Tycoon: Surprise cards.
//
// Edit this list to change the deck (on GitHub: open this file, click the pencil, save; it goes live
// with the next deploy). Hosts can also add their own cards for one game in the lobby, no deploy needed.
//
// Each card is { text: 'What the card says', fx: { ...what happens } }. Pick ONE effect:
//   money: 50              collect $50        money: -50   pay $50 (to the Tims Run pot)
//   collectEach: 20        every player gives you $20
//   payEach: 25            you give every player $25
//   moveTo: 0              go to a space by number (0 = Payday, 8 = The Don Jail, 16 = Tims Run, 20 = Harbourfront, 31 = The Bridle Path)
//   nearest: 'transit'     go to the nearest transit stop ('utility' works too)
//   back: 3                go back 3 spaces
//   jail: true             go straight to jail
//   jailCard: true         Get Out of Jail Free (keep exactly one of these)
//   repairs: [25, 100]     pay $25 per house and $100 per hotel
//   (no fx: {} at all)     just a message, nothing happens
//
// Keep the first 16 cards in this order (saved games refer to cards by position); add new ones at the end.

module.exports = [
  { text: 'You won the Fat Fitter Cup! Collect $150.', fx: { money: 150 } },
  { text: 'Your phone fell in Lake Ontario. Pay $60.', fx: { money: -60 } },
  { text: "It's your birthday! Every player gives you $20.", fx: { collectEach: 20 } },
  { text: 'Kabir bagelled you in front of everyone. Pay every player $25.', fx: { payEach: 25 } },
  { text: 'Advance to Payday and collect $200.', fx: { moveTo: 0 } },
  { text: 'Catch the nearest ride: Union, the M4 Express or an airport.', fx: { nearest: 'transit' } },
  { text: 'Caught doing 140 on the 401! Go straight to Jail.', fx: { jail: true } },
  { text: 'Get Out of Jail Free. Keep this until you need it.', fx: { jailCard: true } },
  { text: 'You forgot your racquet. Go back 3 spaces.', fx: { back: 3 } },
  { text: 'Sunset walk at Harbourfront! Advance there.', fx: { moveTo: 20 } },
  { text: 'House hunting: advance to The Bridle Path.', fx: { moveTo: 31 } },
  { text: 'You found $50 in your tennis bag.', fx: { money: 50 } },
  { text: 'Parking ticket at the Eaton Centre. Pay $40.', fx: { money: -40 } },
  { text: 'Home repairs: pay $25 per house and $100 per hotel.', fx: { repairs: [25, 100] } },
  { text: 'Your rally went viral on the FGTA stream! Collect $100.', fx: { money: 100 } },
  { text: 'Time to restring your racquet. Pay $50.', fx: { money: -50 } },
  // ---- the crew ----
  { text: 'Yara Yara UNC stole your court. Pay $50 to get it back.', fx: { money: -50 } },
  { text: "Umair Hassan gave you a lift in his Prius. Here's $50.", fx: { money: 50 } },
  { text: "You bet $50 on M4 winning the FF Cup. It didn't work. Pay $50.", fx: { money: -50 } },
  { text: "You came 2nd place in a beauty contest with 2 people. Here's $50.", fx: { money: 50 } },
  { text: 'You climbed 3 spots on the FGTA ladder! Collect $100.', fx: { money: 100 } },
  { text: 'Kabir booked the lit courts for the whole night. Pay $40 for your share.', fx: { money: -40 } },
  { text: 'Aakif forgot the balls again. Everyone chips in: collect $10 from every player.', fx: { collectEach: 10 } },
    { text: "Advance to FGTA Court", fx: { moveTo: 29 } },
  { text: "MC needs $20, so be nice and give $50", fx: { money: -50 } },
  { text: "Umair is tired of giving free ride, he charges you $67", fx: { money: -67 } },
  { text: "You bump into Aakif, go back 3 spaces", fx: { back: 3 } },
  { text: "Aziz Shah does the thugg shake and pays you $20", fx: { money: 20 } },
  { text: "Benjamin Netanyahu needs your money. Pay 75$", fx: { money: -75 } },
  { text: "You have converted to Judaism, each player must give you $30", fx: { collectEach: 30 } },
  { text: "Goyim tax. Pay $30 to each player", fx: { payEach: 30 } },
  { text: "Umair Hassan tells the police you damaged his Prius. Go to Jail.", fx: { jail: true } },
];
