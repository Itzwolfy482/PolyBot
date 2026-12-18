// Ecrit par un humain

const { SlashCommandBuilder } = require('discord.js');
const db = require('../../database');
const { buildMarketEmbed } = require('../../utils/marketEmbed');
const { requireMod } = require('../../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('market-reopen')
    .setDescription('Reopen a closed prediction market')
    .setDefaultMemberPermissions(0)
    .addIntegerOption(o => o
      .setName('market')
      .setDescription('Market ID to reopen')
      .setRequired(true)
      .setMinValue(1)
    ),

  async execute(interaction) {
    if (!await requireMod(interaction)) return;

    const marketId    = interaction.options.getInteger('market');
    const market = db.getMarket(marketId);

    if (!market || market.guild_id !== interaction.guildId) {
      return interaction.reply({ content: '❌ Market not found.', flags: 64 });
    }
    if (market.status !== 'closed') {
      return interaction.reply({ content: `❌ Market #${marketId} is **${market.status}** — only closed markets can be reopened.`, flags: 64 });
    }
    db.reopenMarket(marketId);

    const outcomes      = db.getMarketOutcomes(marketId);
    const updatedMarket = db.getMarket(marketId);
    const embed         = buildMarketEmbed(updatedMarket, outcomes);

    if (market.message_id) {
      try {
        const channel = await interaction.client.channels.fetch(market.channel_id);
        const msg     = await channel.messages.fetch(market.message_id);
        await msg.edit({ embeds: [embed] });
      } catch { /* deleted */ }
    }

    console.log(`📊 Market #${marketId} was reopened by ${interaction.user.tag}`);
    await interaction.reply(`🟢 Market #${marketId} is now **open** again — bets are accepted.`);
  },
};
