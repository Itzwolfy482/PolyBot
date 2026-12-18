const { SlashCommandBuilder } = require('discord.js');
const db = require('../../database');
const { requireMod } = require('../../utils/permissions');

const MAX_LENGTH = 2000; // Discord message content limit

module.exports = {
    data: new SlashCommandBuilder()
        .setName('bets')
        .setDescription('See someone\'s bets')
        .setDefaultMemberPermissions(0)
        .addUserOption(o => o
            .setName('user')
            .setDescription('User to check')
            .setRequired(true)
        ),
    async execute(interaction){
        if (!await requireMod(interaction)) return;
        await interaction.deferReply({ flags: 64 });
        const target = interaction.options.getUser('user');
        const allBets = db.marketsWhereUserBet(interaction.guildId, target.id);
        if (allBets.length === 0) {
            return interaction.editReply(`<@${target.id}> has no bets on this server.`);
        }
        const lines = allBets.map(b =>
            "Market : " + b.market_id + " | Amount : " + b.amount + " | Status: " + b.status
        );
        // Keep the most recent bets that fit in a single message
        let reply = "";
        for (let i = lines.length - 1; i >= 0; i--) {
            const next = lines[i] + "\n" + reply;
            if (next.length > MAX_LENGTH) break;
            reply = next;
        }
        return interaction.editReply(reply);
    },
};
