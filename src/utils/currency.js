const { Client } = require('unb-api');

const client = new Client(process.env.UNB_API_TOKEN);

/**
 * Get a user's current cash balance.
 * Returns the cash amount, or throws on API error.
 */
async function getBalance(guildId, userId) {
  const data = await client.getUserBalance(guildId, userId);
  return data.cash ?? 0;
}

/**
 * Deduct coins from a user's cash balance.
 * Throws if they don't have enough funds.
 */
async function deductCoins(guildId, userId, amount) {
  const balance = await getBalance(guildId, userId);

  if (balance < amount) {
    const err = new Error('INSUFFICIENT_FUNDS');
    err.balance = balance;
    err.required = amount;
    throw err;
  }

  // Relative edit so concurrent balance changes (e.g. other UnbelievaBoat
  // commands) between the read and the write are not overwritten.
  const user = await client.editUserBalance(guildId, userId, { cash: -amount });
  return user.cash;
}

/**
 * Add coins to a user's bank balance.
 */
async function addCoins(guildId, userId, amount) {
  const user = await client.editUserBalance(guildId, userId, { bank: amount });
  return user.bank;
}

module.exports = { getBalance, deductCoins, addCoins };
