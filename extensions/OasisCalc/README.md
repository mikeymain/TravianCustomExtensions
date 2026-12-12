# Oasis Finder

Scores nearby oases using observed game data, troop costs and travel estimates.

The rally point farm list shows saved animal counts with species icons beneath each oasis. Select **Def** to sort by defence against the list's main troop type (infantry or cavalry).

**Units needed** estimates the animals and defence at arrival, then shows the recommended troop count, expected losses, travel time and net resources. The count never exceeds the village's own total of that unit, home and away, as read by **Fetch Troops**. Set the **troop loss weight** in the Troops tab.

In **Hero**, the slider beside **Sort** prioritizes targets by estimated HP loss when sorting by **Best score**. Targets up to the band's maximum loss rank first, ordered by score, so a higher band also includes lower-loss targets. The maximums are **Safe** 7%, **Balanced** 15%, **Aggressive** 30%, and **Reckless** no limit. In **Troops**, the same slider sets how much each lost troop's cost counts against net: **Safe** ×3, **Balanced** ×2, **Aggressive** ×1.5, **Reckless** ×1. The raid size is the one with the most weighted net per troop sent, so heavier weights send larger raids that lose fewer troops. With troops entered, **Safe** sends the share with the most total net instead.

**Version 70.68 · JavaScript · Manifest V3**

[Usage guide](../../docs/USAGE.md#oasis-finder) · [Installation](../../README.md#install-in-brave-chrome-or-edge) · [All extensions](../../README.md)

Load this directory with **Load unpacked** in a desktop Chromium browser. No build step is required. Refresh the game page after installation or updates.
