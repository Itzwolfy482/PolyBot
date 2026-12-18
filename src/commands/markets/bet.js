const { SlashCommandBuilder } = require('discord.js');
const db = require('../../database');
const { buildMarketEmbed } = require('../../utils/marketEmbed');
const { deductCoins, addCoins } = require('../../utils/currency');

// Users with a bet currently being processed. Prevents concurrent bets from the
// same user (e.g. rapid prefix commands, which skip the cooldown) from both
// passing validation before either is saved — which could refund a bet twice.
const pendingUsers = new Set();

module.exports = {
  data: new SlashCommandBuilder()
    .setName('bet')
    .setDescription('Place a bet on an open market')
    .addIntegerOption(o => o
      .setName('market')
      .setDescription('Market ID (use /markets to see open markets)')
      .setRequired(true)
      .setMinValue(1)
    )
    .addIntegerOption(o => o
      .setName('outcome')
      .setDescription('Outcome position (1 = first outcome, 2 = second, etc.)')
      .setRequired(true)
      .setMinValue(1)
    )
    .addIntegerOption(o => o
      .setName('amount')
      .setDescription('Amount of coins to bet')
      .setRequired(true)
    ),

  async execute(interaction) {
    await interaction.deferReply({ flags: 64 });

    if (pendingUsers.has(interaction.user.id)) {
      return interaction.editReply('⏳ Your previous bet is still being processed. Please try again in a moment.');
    }
    pendingUsers.add(interaction.user.id);
    try {
      await placeBet(interaction);
    } finally {
      pendingUsers.delete(interaction.user.id);
    }
  },
};

async function placeBet(interaction) {
  if (db.isUserBanned(interaction.guildId, interaction.user.id)) {
    return interaction.editReply('❌ You are banned from betting on this server.');
  }
  
  const marketId   = interaction.options.getInteger('market');
  const outcomePos = interaction.options.getInteger('outcome');
  const amount = interaction.options.getInteger('amount');

  if (!Number.isInteger(amount) || amount === 0) {
    return interaction.editReply('❌ Amount must be different from 0.');
  }

  // ─── Validate market ──────────────────────────────────────────────────────
  const market = db.getMarket(marketId);
  if (!market) {
    return interaction.editReply(`❌ Market #${marketId} does not exist.`);
  }
  if (market.guild_id !== interaction.guildId) {
    return interaction.editReply(`❌ That market is not from this server.`);
  }
  if (market.status !== 'open') {
    return interaction.editReply(`❌ Market #${marketId} is **${market.status}** — betting is closed.`);
  }

  // ─── Validate outcome by position ─────────────────────────────────────────
  const outcomes = db.getMarketOutcomes(marketId);
  const outcome  = outcomes[outcomePos - 1];
  if (!outcome) {
    const valid = outcomes.map((o, i) => `**${i + 1}** — ${o.label}`).join('\n');
    return interaction.editReply(`❌ Invalid outcome number. This market has ${outcomes.length} outcomes:\n${valid}`);
  }

  // ─── Validate/update existing bet on this outcome ────────────────────────
  const existing = db.getUserBet(marketId, interaction.user.id, outcome.id);
  const newAmount = (existing?.amount ?? 0) + amount;
  if (newAmount < 0) {
    return interaction.editReply(
      `❌ You only have **🪙 ${(existing?.amount ?? 0).toLocaleString()}** on **${outcome.label}** in this market.`
    );
  }

  // ─── Adjust coins and save bet ────────────────────────────────────────────
  // The market can be closed/resolved/cancelled while we wait on the currency
  // API, so the DB and the balance must never disagree across that await.
  const bet = { marketId, outcomeId: outcome.id, userId: interaction.user.id };

  if (amount > 0) {
    try {
      await deductCoins(interaction.guildId, interaction.user.id, amount);
    } catch (err) {
      if (err.message === 'INSUFFICIENT_FUNDS') {
        return interaction.editReply(
          `❌ You don't have enough coins. You need **🪙 ${amount.toLocaleString()}** but only have **🪙 ${err.balance.toLocaleString()}**.`
        );
      }
      console.error('Currency API error on bet placement:', err);
      return interaction.editReply('❌ Could not reach the currency API. Please try again later.');
    }

    // Re-check: if betting closed during the deduction, give the coins back
    if (db.getMarket(marketId).status !== 'open') {
      try {
        await addCoins(interaction.guildId, interaction.user.id, amount);
      } catch (err) {
        console.error(`Failed to refund late bet of ${amount} for user ${interaction.user.id} on market #${marketId}:`, err);
        return interaction.editReply(
          `❌ Market #${marketId} closed while your bet was being placed, and the refund of **🪙 ${amount.toLocaleString()}** failed. Please contact a moderator.`
        );
      }
      return interaction.editReply(`❌ Market #${marketId} closed while your bet was being placed — your coins were refunded.`);
    }

    db.placeBet({ ...bet, amount });
  } else {
    // Withdraw from the DB first so a resolve during the refund can't pay out
    // on coins that are also being returned
    db.placeBet({ ...bet, amount });
    try {
      await addCoins(interaction.guildId, interaction.user.id, Math.abs(amount));
    } catch (err) {
      console.error('Currency API error on bet withdrawal:', err);
      if (db.getMarket(marketId).status === 'open') {
        db.placeBet({ ...bet, amount: -amount }); // restore the bet
        return interaction.editReply('❌ Could not reach the currency API. Please try again later.');
      }
      console.error(`Withdrawal of ${-amount} for user ${interaction.user.id} on market #${marketId} was lost — market no longer open`);
      return interaction.editReply(
        `❌ The refund of **🪙 ${Math.abs(amount).toLocaleString()}** failed and the market has since closed. Please contact a moderator.`
      );
    }
  }

  // ─── Refresh the market embed ─────────────────────────────────────────────
  const updatedMarket = db.getMarket(marketId);
  const embed = buildMarketEmbed(updatedMarket, outcomes);
  if (market.message_id) {
    try {
      const channel = await interaction.client.channels.fetch(market.channel_id);
      const msg = await channel.messages.fetch(market.message_id);
      await msg.edit({ embeds: [embed] });
    } catch { /* original message deleted */ }
  }

  await interaction.editReply(
    newAmount === 0
      ? `✅ Bet removed. You now have no coins on **${outcome.label}** in Market #${marketId}.`
      : `✅ Bet updated! Your total on **${outcome.label}** in Market #${marketId} is now **🪙 ${newAmount.toLocaleString()}**.`
  );
}
