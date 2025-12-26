# The Engineer mod

Adds a variety of weapons and mechanics more or less directly ported from Team Fortress 2.

<p style="font-size: 40%">howdy the engineer's in the field, farmboy charm with a megaton yield, I've got a cranium laced with uranium, dispense your offense with the weapons I wield. I'm hot stuff, 'cause I've a hundred degrees, so if ya boil my blood ya get burned on steam; I'm overqualified to leave you nullified and tan your sorry hide, you'd better run n' hide or die by my machines! just a friendly engy, preventin' entry with a deadly sentry. each practical problem i solve, my skill mounts, the only thing higher than my iq is my kill count!</p>

## Engineer Weapons

### Shotgun

*Compared to the Model 37*

A simple and reliable pump-action shotgun.

```diff
+ +20% capacity (5 -> 6)
+ +12.5% extended capacity (8 -> 9)
+ -56% switch delay (900 -> 500)
+ -31% fire delay (900 -> 625)
+ -24% reload time (0.75 -> 0.57)
+ -100% jitter (1.25 -> 0)
+ -8% length (7.85 -> 7.24)
- -10% damage per pellet (10 -> 9)
```

### Panic Attack

*Compared to the shotgun*

A variant of the shotgun better suited for close-quarters engagements.

```diff
+ Pellets are fired in a fixed pattern
+ +50% bullets per shot (10 -> 15)
+ -50% switch delay (500 -> 250)
- +2% reload time (0.57 -> 0.58)
- +63% standing spread (11 -> 18)
- +57% moving spread (14 -> 22)
- +2% length (7.24 -> 7.39)
- -20% damage per pellet (9 -> 7.2)
```

### Frontier Justice

*Compared to the shotgun*

A shotgun made to synergize with one's Sentry Gun by offering a means of avenging its destruction.

```diff
+ Gain revenge crits on Sentry death. 2.5 crits are granted per kill on the sentry (rounded down).
- +2% reload time (0.57 -> 0.58)
- -50% capacity (6 -> 3)
- -56% extended capacity (9 -> 5)
- +19% length (7.24 -> 8.64)
```

The Australium variant of this weapon functions identically, but also tracks kills.

### Rescue Ranger

*Compared to the shotgun*

A weapon that trades self-defense in exchange for improved building maintenance.

```diff
+ Fires special bolts that heal friendly buildings for up to 60 hp at a 4:1 health-to-metal ratio
+ Alt-fire: Use 100 metal to pick up a building you're aiming at, regardless of range
+ -40% recoil penalty (50% -> 30%)
+ -45% recoil duration (550 -> 300)
+ -81% standing spread (11 -> 2)
+ -79% moving spread (14 -> 3)
+ +108% range (48 -> 100)
+ +37.5% projectile speed (0.16 -> 0.22)
- -90% bullets per shot (10 -> 1)
- -33% damage per shot (90 -> 60)
- -33% capacity (6 -> 4)
- -33% extended capacity (9 -> 6)
- +4% length (7.24 -> 7.54)
- Cannot be dropped while hauling
- Marked for Death while and shortly after hauling
```

### Widowmaker

*Compared to the shotgun*

A shotgun which offers infinite sustain in exchange for good aim.

```diff
+ Damage dealt is returned as metal (1:1)
+ No reload necessary
+ -2% length (7.24 -> 7.08)
+ 10% damage bonus against your Sentry's target
- Uses metal as ammo
- Uses 30 ammo per shot
```

### Pomson 6000

*Compared to the shotgun*

A weapon firing a single projectile, somewhat better suited for medium range and spam.

```diff
+ Does not require ammo
+ -45% recoil duration (550 -> 300)
+ -81% standing spread (11 -> 2)
+ -79% moving spread (14 -> 3)
+ +67% range (48 -> 80)
+ Projectile cannot be deleted by the Short Circuit
- -90% bullets per shot (10 -> 1)
- 100ms delay between pressing attack and projectile spawn
- -33% capacity (6 -> 4)
- -33% extended capacity (9 -> 6)
- -31% velocity (0.16 -> 0.11)
- +28% fire delay (625 -> 800)
- -20% damage per shot (90 -> 72)
- +13% length (7.24 -> 8.15)
- 20% damage against obstacles & Engineer buildings (72 -> 14.4)
```

### Pistol

*Compared to the G19*

An easy-to-spam sidearm.

```diff
+ The first shot is perfectly accurate (FSA cooldown: 1.25s)
+ Fires automatically
+ -31% reload time (1.5 -> 1.035)
+ +69% damage per shot (13 -> 22)
- +36% fire delay (110 -> 150)
- +50% standing spread (4 -> 6)
- +25% moving spread (8 -> 10)
- -20% capacity (15 -> 12)
- -16% extended capacity (24 -> 20)
- No dual variant
```

### Wrangler

A utility item that greatly increases your Sentry Gun's resilience and allows you to manually target enemies outside of its range; however, it does quite literally nothing without a Sentry Gun.

```diff
Take manual control of your Sentry Gun when active
+ Alt-Fire: Fire Level 3 Sentry Gun rockets
Level 3 Sentry Gun rockets explode at the cursor

Wrangled Sentry Guns have these effects:
+ -50% fire delay for bullets (0.2 -> 0.1; 0.1 -> 0.05)
+ -26% fire delay for Level 3 rockets (3.06 -> 2.25)
+ +100% range for bullets (101 -> 202)
+ +71% max range for Level 3 rockets (150 -> 256)
+ Incoming damage reduced by 66%
- Incoming repairs (health & ammo) reduced by 66%
- -22% speed for bullets (0.45 -> 0.35)
- +2° spread for bullets (0° -> 2°)
- Sentry Gun is disabled for 3 seconds after Wrangler is stowed (either by switching weapons or owner death)
```

### Short Circuit

A utility item that allows you to prevent damage by deleting others' bullets & grenades.

```diff
+ Alt-Fire: Launches a projectile-deleting energy ball. Costs 65 metal.
+ No reload necessary
- Uses 5 metal per shot
- -90% damage vs obstacles & Engineer buildings (10 -> 1)
- Uses metal for ammo
- Cannot pick up buildings while active
- Minicrits whenever it would normally crit
```

### Wrench

A basic tool necessary for creating, repairing, maintaining, and upgrading buildings. Hitting a newly-constructed or newly-redeployed building temporarily speeds up construction. The Australium wrench functions identically, except that it also tracks kills.

*Compared to the Fists*

```diff
+ +225% damage per hit (20 -> 65)
+ +50% melee range (1.5 -> 2.25)
+ Fires automatically
+ Can interact with friendly buildings (boost, repair, upgrade, and refill ammo)
- +220% fire delay (250 -> 800)
- +300% hit delay (50 -> 200)
```

### Jag

A wrench centered around creating buildings faster, at the cost of decreased maintainability.

*Compared to the Wrench*

```diff
+ -15% firing delay (800 -> 680)
+ +30% construction boost (+150% -> +180%)
- -20% repair rate (3 hp/metal -> 2.4 hp/metal)
- -25% damage per hit (65 -> 48.75)
```

### Southern Hospitality

A wrench better suited at smacking others, so long as they don't have a Flare Gun.

*Compared to the Wrench*

```diff
+ On hit: Inflict 5 seconds of bleed
- +20% vulnerability to fire while in inventory
```

### Eureka Effect

A teleporter-focused wrench that can be very flexible.

```diff
+ Press 'alt fire' to teleport to your Teleporter Exit (regardless of if it is active)
+ -50% construction & upgrade cost for teleporters (50 -> 25; 200 -> 100)
- Construction boost halved (+150% -> +75%)
- -20% metal from all sources
```

### Gunslinger

A revolutionary item that completely pivots the playstyle by providing highly-disposable Mini-sentries and increasing your max health, this item is very offensively tuned. Can still interact with other buildings as normal.

```diff
Replaces Sentry Guns with Mini Sentries
+ +20% max health on owner
+ Third successful punch in a row is guaranteed to be a Critical Hit.
```

## Non-Engineer weapons

Other items added from TF2, either because they were fun, interesting or both.

### Flare Gun

A single-shot moderately long-range weapon with a potential for terrifying burst damage.

```diff
+ Deals critical hits against burning players
+ Lights targets on fire for 7.5 seconds
- No airdrops called when fired
```

### Disciplinary Action

A whip that can be used to help teammates move around more efficiently.

*Compared to the Fists*

```diff
+ On hit teammate: Boost both players' speed for several seconds
+ +143% damage per-hit (20 -> 48.75)
+ 400% melee range (1.5 -> 7.5)
+ Fires automatically
- +220% fire delay (250 -> 800)
- +300% hit delay (50 -> 200)
```

### Holy Mackerel

Getting hit by a fish has got to be humiliating

*Compared to the Fists*

```diff
Every successful hit on an enemy is announced in the killfeed
+ Fish
+ +75% damage per-hit (20 -> 35)
+ +50% melee range (1.5 -> 2.25)
+ Fires automatically
- +100% fire delay (250 -> 500)
- +300% hit delay (50 -> 200)
```

### Neon Annihilator

A good reason to stay out of the water

*Compared to the Fists*

```diff
+ Fires automatically
+ +160% damage per-hit (20 -> 52)
+ +50% melee range (1.5 -> 2.25)
+ Critical hits against players that have been in water in the last 5 seconds
+ +225% damage against obstacles (20 -> 65)
- +220% fire delay (250 -> 800)
- +300% hit delay (50 -> 200)
```

### Axtinguisher

A fire axe that pairs very well with the Flare Gun to offer a massive burst of damage.

*Compared to the Fire Hatchet*

```diff
+ Fires automatically
+ +10% melee range (2.05 -> 2.25)
+ Minicrits burning targets and extinguishes them
+ Damage increases with remaining duration of afterburn
+ Killing blows on burning players grants a speed boost
- -12% damage per-hit (50 -> 44)
- -50% damage against obstacles (100 -> 44)
- -50% piercing damage (100 -> 44)
- -82% damage against ice (250 -> 44)
- +90% fire delay (420 -> 800)
- +11% hit delay (180 -> 200)
```

### Cow Mangler 5000

A retro-futuristic rocket launcher that can disable buildings with a powerful charged shot

*Compared to the Firework Launcher*

```diff
+ Does not require ammo
+ Alt-fire: Fire a charged shot that deals mini-crits, ignites players, and disables buildings for 4 seconds
+ +33% capacity (3 -> 4)
+ +60% extended capacity (5 -> 8)
+ -36% fire delay (1250 -> 800)
+ -56% switch delay (900 -> 500)
+ -34% reload time (1250 -> 830)
+ -24% recoil duration (925 -> 700)
+ -50% standing spread (5 -> 2.5)
+ -70% moving spread (14 -> 4.2)
+ +17% range (120 -> 140)
- -23% total damage (20+97 -> 0+90)
- -33% projectile speed (0.15 -> 0.1)
- -80% damage vs obstacles & Engineer buildings (97 -> 18)
- Minicrits whenever it would normally crit
```

### Ullapool Caber

A stick grenade which explodes on the first hit, causing massive damage to both parties

*Compared to the Fists*
```diff
The first hit causes an explosion
+ +175% damage per hit (20 -> 55)
+ +50% melee range (1.5 -> 2.25)
- +284% fire delay (250 -> 960)
```

### Crusader's Crossbow

A utility device that allows for long-range healing of allies. Close-range damage varies from 38-75, and healing varies from 75-150.

```diff
Damage/healing varies inversely with distance
+ Fires special bolts that can heal teammates
+ Hitting a teammate with a healing bolt restores health and adrenaline
- Single-shot
```

### Grenade Launcher

A powerful weapon that fires explosive "pills". Pills are on a 2.3 second fuse, are physics-active, and explode when hitting enemy players or Engineer buildings. However, if they hit a surface (e.g. obstacle, or regular building like a house) or touch the ground, they no longer impact-detonate, and deal 40% less damage.

### Rocket Launcher

A weapon firing deadly rockets at long range

*Compared to the Firework Launcher*

```diff
+ +33% capacity (3 -> 4)
+ +60% capacity (5 -> 8)
+ -36% fire delay (1250 -> 800)
+ -56% switch delay (900 -> 500)
+ -34% reload time (1250 -> 830)
+ -24% recoil duration (925 -> 700)
+ -50% standing spread (5 -> 2.5)
+ -70% moving spread (14 -> 4.2)
+ +17% range (120 -> 140)
- -23% total damage (20+97 -> 0+90)
- -33% projectile speed (0.15 -> 0.1)
```

### Scattergun

A shotgun suited for fast-paced close-quarters combat

*Compared to the Shotgun*

```diff
+ -7% reload time (0.57 -> 0.53)
+ -6% length (7.24 -> 6.8)
+ +17% damage per shot (90 -> 105)
```

### Dragon's Fury

A fireball launcher that pairs very well with the Flare Gun

```diff
+ Fires fireballs that pierce players and Engineer buildings
+ On hit player: lights players on fire for 2.5 seconds
+ On hit: Firing cooldown reduced by 34% (800 -> 530)
- -75% damage penalty against non-burning players
```

## Mechanics

Damage modifiers only work against other players. This means that a Critical hit deals the same damage to a rock as a non-critical, and that self-damage never takes these modifiers into account.

### Critical hits (Crits)

Deals triple damage. *Crit-boosted* players have special visual effects around them. Bullets, melee hits, and throwables can all be critical. Being "crit boosted" does not increase the damage from one's Sentry.

Note that Crits override minicrits.

### Mini-crits

Deals 35% more damage. Slight visual indictor. Mini-crit boosts _do_ transfer over to one's Sentry Gun.

### Marked for Death

Receive 35% more damage (Minicrit) from all sources (including things like bleed & afterburn). Does not stack with Minicrits—if a target is Marked for Death and is hit by a Minicrit, they still only take 35% more damage.

### Bleeding

Take 4 damage every 0.5 seconds (does not ignore armor). Upon hitting a bleeding target with the same weapon that caused the bleeding, the effect's duration is simply renewed. Thus, a single weapon cannot inflict more than one instance of bleed upon a single target. However, if a player is hit by two different bleed-inflicting weapons, both bleed effects will stack.

Bleeding can be stopped either by waiting it out, or taking a bandage/medikit.

### Fire

Similar to bleed, fire causes 4 damage every 0.5 seconds (does not ignore armor), and can be cured by using a bandage/medikit. It can also be cured by going into water for 1 second. Unlike bleed, fire cannot stack under any circumstance—being hit by multiple fire-inflicting weapons simply refreshes the duration of the fire.

### Speed boost

Increases current move speed by 40%, indicated by a "trail" effect.

## Buildings

The Engineer's most defining trait: his buildings. Buildings do not take obstacle damage from any source, and instead have their own multiplier (a "building multiplier") which differs from weapon to weapon.

### Teleporter

Comprised of an entrance and exit, teleporters can instantly transport teammates across large distances. After using a teleporter, it needs to recharge for a short while. If an enemy player is standing on the teleporter exit and someone uses it, the enemy in question is killed. The teleporters are linked—you can repair/upgrade one end by hitting the other, but if one teleporter is destroyed, the other end is downgraded back to level 1.

Each level of teleporter increases the teleporter's health and decreases the time needed to recharge (10s -> 5s -> 3s)

### Dispenser

The dispenser supports teammates in its relatively small range by granting them an infinite source of health, ammo, adrenaline, and metal. Ammo is only dispensed for weapons the player has. The Dispenser hands out metal from its 400 metal reserve, regenerating some metal every 5 seconds. Dispensers can supply as many teammates as are in its radius (although this means it runs out of metal sooner!), and multiple Dispensers can stack their effects onto a single target.

Each level increases the dispenser's health and causes its dispensed quantities to be given out faster (metal is also regenerated faster).

### Sentry Gun

Perhaps Engineer's most notorious building, the sentry gun targets enemies within its detection radius with almost-perfect aim. However, it cannot see through obstacles nor friendly buildings; its range is also not that large (~4x scope), and it can take a while for it to lock onto its target (especially if said target is behind the Sentry when it notices them). It will prioritize shooting players over enemy buildings.

Each level increases the sentry's health, hitbox size, and adds a new way for the sentry to damage opponents. Of all the buildings, sentry guns are the most restrictive with regards to placement.

### Mini Sentry Gun

Built by the Gunslinger, the Mini Sentry aims to be a more combat-effective version of the regular Sentry Gun. Being more disposable and cheaper than regular Sentry Guns, they're less suited for strong defensive holds, and more suited for fast, active combat. They are also much more lenient with placement (same clearance as a Dispenser).

*Compared to a level 1 Sentry Gun*

```diff
+ Builds 150% faster
+ +35% max turn speed (200°/s -> 260°/s)
+ -23% build cost (130 metal -> 100 metal)
+ -25% firing delay (200 -> 150)
+ -25% hitbox size (5 -> 3.75)
+ Begins construction with 50 health (instead of 1)
- -33% max health (150 -> 100)
- -50% damage per shot (16 -> 8)
- Cannot be upgraded
```

### Construction boosting

Buildings will automatically build themselves when initially placed, meaning you can place one and go do something else while it constructs. However, this usually takes around 10-15 seconds. All buildings can have their construction speed boosted by hitting them with one of the wrenches (in this context, the Gunslinger counts as a wrench). This typically increases their construction rate to 2.5x speed! The Jag increases this to 2.95x speed, whereas the Eureka Effect provides a smaller increase at 1.75x speed.

While constructing, buildings have their health scale from 1 to full health (except Mini Sentries, which start at 50 health). This makes it trivial to destroy a building which is irresponsibly placed in someone's face.

### Hauling & redeploying: moving that gear up

If a building needs to be moved, it can be picked up by interacting with it. This will make you start "*hauling*" the building. While hauling, the only actions you are allowed to do are interacting with obstacles (doors, buttons, etc), switching scopes, and picking up/dropping loot (you cannot drop the Rescue Ranger while hauling though); it's therefore important to only haul buildings in the absence of threats. Hauling also slows you down by 10%.

Once a suitable new location is found, simply press the fire input (usually left-click) to place down the building, and it will start re-building itself up to the level it was at when picked up. The initial construction animation will be completed noticeably faster than when the building was first constructed, and can be sped up even further in the same way construction boosting works—however, the upgrade animations will play out normally, and cannot be sped up.

While constructing itself, buildings cannot be healed manually—however, they have a bit of autoheal, which can help tank some incoming damage. Once they reach the upgrade animations, the autoheal stops, but you are allowed to heal the building normally. However, *beware*! Both for the autoheal and the manual healing, you cannot heal a building of any damage that was dealt *before* the building was picked up. In order to heal damage that was dealt beforehand, you have to wait for the building to completely finish redeploying. Additionally, the building obviously can't be picked back up until it finishes redeploying.

This means that redeploying buildings requires foresight, which increases with the level of the building—Level 3 buildings tack on almost 3 extra seconds to the redeployment procedure with their upgrade animations.

## Changes compared to TF2

Here is a list of changes made to mechanics/items when porting them from TF2.

### General mechanics
- ### Hitscan
    In TF2, all bullet-based weapons (shotguns, pistols, sentry guns, rifles, miniguns, etc) deal damage using what's known as *hitscan*, wherein upon firing, a line is traced from the source in the direction that they are looking, and hit detection is done based on that (hence the name). In that sense, bullets have "infinite velocity". Thus, there is never a need to "lead one's shot"; crosshair on enemy + click = deal damage.

    Additionally, hitscan has effectively infinite range. Obviously, these two things do not translate well to suroi.

    For shotguns, they use the Model 37's range & velocity as a baseline.

    Sentry Guns fire bullets that have a velocity only slightly below the L115A1 (0.45 vs 0.5), and whose range is the sentry's detection radius (which is itself slightly less than the G19's range)

    The pistol uses the G19's speed and range as a baseline for its projectiles.

- ### Recoil & speed
    The majority of TF2's weaponry does not slow the player down when active nor when firing. This concept has not been kept, and all weapons apply a suroi-like speed penalty when active and when firing.

- ### Damage falloff & ramp-up
    TF2's damage is subjected to ramp-up and falloff. Ramp-up increases damage dealt to targets close to the source, and falloff decreases damage dealt to targets far away from it. Suroi has neither of these mechanics, which mostly benefits weapons like the Rescue Ranger and Pomson (and was a contributing reason to keeping their ranges relatively low).

- ### Weapon handedness
    TF2's shotguns and pistols are depicted as left-handed firearms (because the ejection port is on the left-hand side). To match suroi's aesthetics, the firearms have been mirrored to be right-handed. This is a purely visual change.

- ### First-shot accuracy
    In TF2, most weapons that fire a single projectile (which is to say, things like the Pistol, Rescue Ranger, Flare Gun, rocket launchers, sniper rifles, etc) are perfectly accurate and only have spread come into effect if a shot is fired within 1.25 seconds of the last one. In suroi, this mechanic could be translated 1-to-1 (and has been for the Pistol); however, these weapons have been given a small amount of spread mostly for the sake of consistency with other weapons in suroi.

- ### Weapon restrictions
    TF2 categorizes all weapons as either Primary, Secondary, or Melee. Each player carries a Primary, Secondary, and Melee weapon, meaning that it's impossible to—for example—have a Shotgun and Panic Attack.

    Suroi, while also having three weapon slots, only distinguishes melee weapons and ranged weapons. Thus, while it's still impossible to have multiple wrenches at the same time, it's possible to equip two would-be Primaries, or would-be Secondaries—for example, Short Circuit + Pistol, or Frontier Justice + Rescue Ranger.

- ### Metal generation
    Metal can be obtained from various sources in TF2. Apart from Dispensers (which take time to set up) and the Widowmaker (which is situational and risk/reward), there are also naturally spawning ammo packs and the ammo packs dropped by players on-death. The lack of these two things in suroi makes a metal economy very stringent—the Dispenser would automatically become the most important building, and being under 100 metal at any time would be dangerous, since you would not be able to replace a destroyed Dispenser and would thus have no way to regain metal, compromising the rest of your building-related operations.

    Thus, to combat the greatly reduced general availability of metal, killing players instantly grants 100 metal to the killer. However, kills by non-wrangled Sentry Gun only award 50 metal. Downing a player (either yourself or with a Sentry) awards 25 metal. Destroying buildings grants metal based on the level of the building, and if you have no active dispenser, you very slowly regenerate metal.

- ### Other miscellaneous interactions with base game mechanics
    - Gas deals 3x damage to buildings, but only ramps up with respect to distance, not time (gas damage against players increases both with distance from safe zone & time spent in gas)
    - Dispensers won't heal players that are in gas or that are downed (no hp/adren, but other items like ammo are still dispensed)
    - Airdrops destroy buildings as expected
    - The Rescue Ranger, Wrangler, Short Circuit, Flare Gun, Crusader's Crossbow, and Grenade Launcher cannot benefit from the Flechettes perk

### Weapon-specific

- ### Frontier Justice Revenge Crits
    In TF2, this weapon grants 2 revenge crits per kill and 1 revenge crit per assist on one's Sentry Gun. Since suroi has no assists, the second part is not applicable. To remedy this, the Frontier Justice grants 2.5 crits per kill, with the final amount being rounded down (1 kill = 2 crits, 2 kills = 5 crits, 3 kills = 7 crits, etc)

- ### Rescue Ranger long-range pickup
    In TF2, the Rescue Ranger's ability to pick up buildings at range for 100 metal (henceforth called "yoinking") is restricted to you being able to place your crosshair on the building in question and right-click—thus, it requires line-of-sight.

    However, in a top-down game, line-of-sight is a lot harder to gauge than in a first-person shooter. Not only that, the distance you can yoink a building in TF2 is theoretically infinite, whereas suroi is limited by whatever your scope happens to be.

    To make the mechanic less annoying, this rule has been relaxed to only apply to trying to yoink buildings across non-adjacent layers. In other words, if you are on the same layer as your building, you may pick it up from anywhere (given, of course, that you have the required metal) For example, standing in HQ's top floor, you will not be able to yoink a building outside on the ground. You will however be able to yoink a building in the staircase from anywhere on the second floor (provided you can see it in your 1x scope FoV).

- ### Projectile-firing weapons (Rescue Ranger, Pomson 6000, Flare Gun, Crusader's Crossbow)
    These weapons fire projectiles in TF2, and we can translate their TF2 speed into suroi speed:

    <table style="text-align: center">
        <thead>
            <tr>
                <td>Weapon</td>
                <td>Proj. Speed (Hu/s)</td>
                <td>Proj. Speed (su/ms)</td>
                <td>Similar to</td>
                <td>Damage</td>
                <td>Similar to</td>
            <tr>
        </thead>
        <tbody>
            <tr>
                <td>Rescue Ranger</td>
                <td>2400</td>
                <td>0.22</td>
                <td>G19</td>
                <td>60</td>
                <td>RSh-12</td>
            <tr>
            <tr>
                <td>Pomson 6000</td>
                <td>1200</td>
                <td>0.11</td>
                <td>HP18</td>
                <td>72</td>
                <td>Mosin-Nagant</td>
            <tr>
            <tr>
                <td>Flare Gun</td>
                <td>2000</td>
                <td>0.183</td>
                <td>CZ-75A</td>
                <td>30 (+60 fire)</td>
                <td>SR-25 (VKS)</td>
            <tr>
            <tr>
                <td>Crusader's Crossbow</td>
                <td>2400</td>
                <td>0.22</td>
                <td>G19</td>
                <td>38-75</td>
                <td>DEagle - Tango 51</td>
            <tr>
        </tbody>
    </table>

    For the ranges of these weapons' projectiles, they were all kept relatively short range. This choice is somewhat arbitrary, but is meant to prevent spam—these weapons already deal respectable damage.

    Also note that except for the Pomson, these weapons' projectiles do not ricochet off of metal surfaces.

- ### Flare Gun & Crusader's Crossbow
    These weapons do not automatically reload like in the original game.

- ### Healing through armor
    In TF2, there are not many protective modifiers; for the most part, the health seen on-screen ('actual health') is the amount of damage an enemy needs to deal to kill you ('effective health'). While there exist items that can affect a player's effective health (Battalion's Backup, Übercharge, etc), they are temporary and take time to build up, and (typically) depend on a single source.

    In contrast, suroi and surviv grant easy-to-access permanent boosts to effective health in the form of armor, which healing items bypass—a bandage always heals 20 HP, but with full lvl3 armor, 20hp is 57 eHP. This interacts badly with Dispensers and the Crusader's Crossbow however, since those are balanced around healing real health.

    To give a sense of scale, a level 3 Dispenser heals 20 HP per second, which is a bandage every second. With full level 3 armor, this is 57 eHP per second. Then take into account the fact that a player can move at full speed & shoot while being healed (which is not true of a bandage), and the fact that multiple Dispensers can stack healing, and that players can hide inside/behind Dispensers to block bullets, and that the Dispensers can be healed (effectively acting as a rock you can heal), and that Dispensers don't ever run out of healing…

    You get that Dispensers are extremely strong stalling tools—in a game which already has very strong stalling.

    As for the Crossbow, it's pretty simple: 75 HP is insanely strong, and that's the _lowest_ it can do. The specifics of this are discussed in the next bullet point, but it should be pretty easy to see why healing someone for 200 eHP is sorta too strong.

    Thus, healing from Dispensers and the Crusader's Crossbow is reduced by half as much as damage; that way, armor is still a tiny advantage. More specifically, take an armor combo that has, say, 40% protection. That means that damage is reduced by 40%, whereas healing from these two sources will be reduced by 20%.

- ### Crusader's Crossbow heal-on-hit & healing nerf
    The Crusader's Crossbow (or just "crossbow") provides an option for long-range healing. In TF2, it is the only weapon capable of healing at significant range, and in suroi, it is one of the two methods of directly healing teammates. Thus, this weapon becomes polarizing; on the one hand, 75 health (which pierces armor) is very strong, to the point that one could reasonably argue that the crossbow is OP in 2v2 or 4v4 scenarios. On the other hand, using the crossbow is not very fun because it's useless as a combat tool (which also makes this item completely pointless in solos)—it therefore creates a reliance between the user and their team. This is fine for Medic in TF2, who is modeled around supporting his team, and who is intentionally made very bad at direct, conventional combat; however it doesn't suit suroi/surviv's idea of making each player completely autonomous.

    As mentioned in the last bullet point, the Crossbow's healing is affected by armor by half as much as damage. To give people an incentive to use the item, hitting a teammate restores some health & adrenaline. This way, someone can use the crossbow completely selfishly (just to get some hp back) and still end up helping the team (someone else is now healthier for it).

    This heal-on-hit also varies inversely with distance.

- ### Panic Attack incremental spread
    The Panic Attack's spread in TF2 gradually augments as one fires it in quick succession, resetting after about a second of cease-fire (similar to first-shot accuracy). However, since suroi doesn't have incremental spread, this mechanic was replaced by a fixed spread which happens to be larger than the stock Shotgun.

- ### Pomson 6000
    The original Pomson had the ability to drain the cloak meter of enemy spies and the Über meter of enemy medics. Neither of these mechanics exist in suroi. The Pomson also receives a considerable indirect buff due to the absence of damage falloff, and the fact that the projectile actually goes to the crosshair (but it's still pretty bad)

- ### Wrangler auto-aim
    In TF2, the Wrangler comes with a small aim-assist when targeting enemies outside of the Sentry Gun's default range. This was not ported to suroi because aiming on a 2d plane is already easy enough. Furthermore, the aim-assist makes sense for hitscan, but less so for projectiles. Adding one would probably prove more intrusive than helpful.

- ### Short-Circuit alt-fire
    The projectile-zapping power of the Short Circuit's energy ball has received an indirect buff due to the complete absence of hitscan. This means it can delete bullets from any weapon, except the Pomson 6000 but including Sentry Guns'. It can also delete grenades and C4.

    The bug wherein a Short Circuit ball can explode multiple times is not emulated, and the Short Circuit's energy ball cannot be blocked by the Pan.

    Unlike in TF2, the ball's projectile-deleting power is simulated every tick instead of once every 0.105 seconds (~7 ticks for TF2's norm of 66 ticks/second). Suroi servers typically run at 40 ticks per second, meaning that the ball runs its logic about every 25 ms.

- ### Gunslinger health boost
    Max health boots in suroi work based on percentages. Thus, the Gunslinger's health increase (125 -> 150) was translated as a percentage (20%).

- ### Eureka Effect
    Spawn rooms don't exist in the base game, so the Eureka Effect just teleports to the Teleporter Exit, without asking for a destination. If the teleporter exit is destroyed during the animation, the animation continues, but at the end, the player isn't teleported.

- ### Dragon's Fury
    No airblast mechanic exists for now. It may or may not be added in the future.

### Engineer buildings

- ### Damage multipliers (firearms)
    As mentioned earlier, buildings don't take obstacle damage from any weapons. Levelled Sentry Guns (for which this is the most relevant) already have many downsides in that they take considerable time & resources to set up, have very limited range, and have non-instant reaction & action times. (for example, corner-peeking a Sentry Gun—rapidly peeking out, firing, and ducking back before the Sentry can lock on and fire—is a pretty easy and reliable way to cleanly destroy an unattended Sentry).

    To give specific numbers, here is a table summarizing some weapons' performance against obstacles (this takes into account weapon capacities & reloading).

    <table style="text-align: center">
        <thead>
            <tr>
                <td>Weapon</td>
                <td>Base damage</td>
                <td>Obstacle mult.</td>
                <td>Fire delay (ms)</td>
                <td>Obstacle DPS</td>
                <td>TtK (s; level 1; 130 HP)</td>
                <td>HtK (level 1; 130 HP)</td>
                <td>TtK (s; level 3; 216 HP)</td>
                <td>HtK (level 3; 216 HP)</td>
            <tr>
        </thead>
        <tbody>
            <tr>
                <td>G19</td>
                <td>13</td>
                <td>1</td>
                <td>110</td>
                <td>~118.18</td>
                <td>1.21</td>
                <td>12</td>
                <td>3.26</td>
                <td>17</td>
            <tr>
            <tr>
                <td>MP-40</td>
                <td>11</td>
                <td>1</td>
                <td>90</td>
                <td>~122.22</td>
                <td>1.17</td>
                <td>14</td>
                <td>1.71</td>
                <td>20</td>
            <tr>
            <tr>
                <td>Model 37</td>
                <td>100</td>
                <td>1</td>
                <td>900</td>
                <td>~111.11</td>
                <td>0.9</td>
                <td>2</td>
                <td>1.8</td>
                <td>3</td>
            <tr>
            <tr>
                <td>AK-47</td>
                <td>14</td>
                <td>1.5</td>
                <td>100</td>
                <td>210</td>
                <td>0.7</td>
                <td>8</td>
                <td>1</td>
                <td>11</td>
            <tr>
            <tr>
                <td>SR-25</td>
                <td>33</td>
                <td>1.5</td>
                <td>200</td>
                <td>247.5</td>
                <td>0.6</td>
                <td>4</td>
                <td>0.8</td>
                <td>5</td>
            <tr>
            <tr>
                <td>Stoner-63</td>
                <td>14.25</td>
                <td>2</td>
                <td>90</td>
                <td>~316.67</td>
                <td>0.45</td>
                <td>5</td>
                <td>0.63</td>
                <td>8</td>
            <tr>
        </tbody>
    </table>

    These times are very fast, and it's also worth comparing building health to player effective health to better put them into perspective (highlighted numbers are similar to building level healths):

    <table style="text-align: center">
        <thead>
            <tr>
                <td>eHP</td>
                <td>None</td>
                <td>Level 1</td>
                <td>Level 2</td>
                <td>Level 3</td>
            <tr>
        </thead>
        <tbody>
            <tr>
                <td>None</td>
                <td>100</td>
                <td><b>125</b></td>
                <td>153.85</td>
                <td><b>181.82</b></td>
            <tr>
            <tr>
                <td>Level 1</td>
                <td>111.11</td>
                <td>142.86</td>
                <td><b>181.82</b></td>
                <td><b>222.22</b></td>
            <tr>
            <tr>
                <td>Level 2</td>
                <td>117.65</td>
                <td>153.85</td>
                <td>200</td>
                <td>250</td>
            <tr>
            <tr>
                <td>Level 3</td>
                <td><b>125</b></td>
                <td>166.66</td>
                <td><b>222.22</b></td>
                <td>285.71</td>
            <tr>
        </tbody>
    </table>

    Although it seems silly, it's also worth remembering that unlike players, buildings don't move at all and have way larger hitboxes, making them very easy to hit. Players can also heal way more efficiently than buildings, both with adrenaline and healing items—these methods aren't subject to reduction by the armor. Using a bandage while wearing full lvl 3 armor heals 57 eHP.

    So for all those reasons, it was deemed unnecessary to make buildings take obstacle damage, since it would just make them too easy to destroy even when actively maintained (the stock wrench has a max healing rate of 127.5 HP/s).

    Calculating the relevant time-to-kill metrics for common TF2 weapons, we arrive with times hovering in the 1.5 second range (against level 3 sentry guns).

    Miniguns stand out as having sub-1 second ttk's, but can only achieve such times if the user is very close to the Sentry—outside of the Sentry's range, this ttk can be way _higher_ than other weapons, because of miniguns' high spread. Suroi's assault rifles and LMGs are comparatively very very accurate; to compensate, they need to have large damage penalties against buildings.

    These penalties are applied on a case-by-case basis. That being said:
    - The .50 pistols have a 20% penalty
    - Most assault rifles have a 40% penalty
    - LMGs have a 30% penalty
    - Shotguns have no penalty (except explosive shotguns—see next section—and the MP-153, at 40%)
    - Sniper rifles have no penalty
    - DMRs have a 40% penalty

- ### Damage multipliers (explosions)
    While buildings are meant to be weak to explosions, and while Demoman & Solider both counter Engineer in the original game, having buildings take obstacle damage from grenades would lead to the same issue as the last entry. In fact, for a lot of explosions, having buildings take normal damage from them would be too oppressive. For this, we can once again turn to a table for some solid numbers and reference points:

    <table style="text-align: center">
        <thead>
            <tr>
                <td>Name</td>
                <td>Explosion</td>
                <td>Total shrapnel dmg.</td>
                <td>Total damage</td>
                <td>Max. range (units)</td>
            <tr>
        </thead>
        <tbody>
            <tr>
                <td>Frag Grenade</td>
                <td>120</td>
                <td>150</td>
                <td>270</td>
                <td>25</td>
            <tr>
            <tr>
                <td>C4</td>
                <td>130</td>
                <td>0</td>
                <td>130</td>
                <td>25</td>
            <tr>
            <tr>
                <td>USAS-12</td>
                <td>30</td>
                <td>26</td>
                <td>56</td>
                <td>16</td>
            <tr>
            <tr>
                <td>Firework Launcher</td>
                <td>97</td>
                <td>51</td>
                <td>148</td>
                <td>25</td>
            <tr>
            <tr>
                <td>Barrel</td>
                <td>130</td>
                <td>20</td>
                <td>150</td>
                <td>25</td>
            <tr>
        </tbody>
    </table>

    Looking at just the explosion damage alone (since shrapnel is not very reliable), most of these are already very high—two of them outright one-shot level 1 buildings. Then there's the fact that the two throwables are, compared to a Demoman's pills for example, longer-ranged (given a high scope), and much more spammable due to availability and carry capacity. For reference, the items made specifically for destroying buildings in TF2 deal around 110-120 damage, and the other explosives sit around 90-100. Looking at the weapons, the Firework Launcher stands out as being on-par with the aforementioned "anti-building" weapons: but as seen in the previous section, most weapons in this game are already really good at that. The opposite can be said of the USAS (and M590) which are probably among the worst weapons for dealing with buildings (and are properly "bad" at it) The last entry, the barrel, was really only included for additional reference: obviously, anyone who places a building close to a barrel is asking for trouble.

    With all that in mind, grenades do reduced damage to buildings, whereas the USAS and M590M have damage bonuses against them. The Firework Launcher has a slight damage nerf, and all other explosions—being the result of naturally generated and unmoving phenomena—are unchanged.

- ### Building collisions
    In TF2, friendly buildings only have collisions if you are the one who built them—thus, it is possible to crouch inside of someone else's dispenser, thereby making enemy fire hit the dispenser instead of you. This is referred to as "dispenser armor". If translated to suroi as-is, a majority—if not all—of the character model would be hidden (especially with Dispensers).

    However, making all buildings collidable would make navigation among a sea of buildings frustrating, not to mention open the door for griefing (ex: blocking a passage with a sentry/dispenser). Thus, as a middle ground, friendly buildings have no collisions for the first 500ms you are inside them. Afterwards, they will apply an outward force on you. Note that you will always collide with your own buildings or enemy buildings; this applies only to buildings built by teammates.

- ### Sentry Gun firing delays
    Sentry Guns' firing delays are strange. Level 1 sentry guns are supposed to fire every 0.2 seconds, and Level 2-3 sentries every 0.1 seconds. However, in TF2, sentries are only simulated every 3 ticks = 0.045 seconds. Thus, Level 1 sentries fire every 0.225 seconds and level 2-3 sentries fire every 0.135 seconds.

    On their own, these differences are not too large, but strange things occur with the Wrangler. Strictly speaking, this item doubles a sentry's firing speed. Thus, level 1 sentries are supposed to fire every 0.1 seconds, and level 2-3 sentries are meant to fire every 0.05 seconds. With the rounding mentioned, wrangled level 1 sentries fire every 0.0135 seconds and wrangled level 2-3 sentries fire every 0.09 seconds.

    The difference between 0.05 and 0.09 is quite large (20 rounds/second -> 11 rounds/second). For this mod, it was chosen to use the sentries' *__base values__*, ignoring the effects of rounding. Thus, wrangled level 2-3 sentry guns fire 20 times a second, meaning they can empty their ammo supply in 10 seconds.

- ### Dispensers
    Dispensers do not provide double metal when touching them, and their area-of-effect is circular (equivalent of 96 Hu) instead of a rectangular axis-aligned box. (This is a slight buff)

    Additionally, dispensers provide a small amount of adrenaline. It was chosen to avoid making them give grenades and consumables. Grenade spam is already a prevalent problem in the base game. Considering that being healed by a Dispenser doesn't prevent you from using your weapons nor slow you down (as opposed to using a soda/bandage), not receiving consumables from Dispensers should act as a counter-balance to this.

    Because of technical limitations, Dispensers can only rotate by steps of 90° (in other words, there can never be a "diagonally facing" dispenser). Being a top-down game, the Dispenser's iconic CRT screen is not visible—thus, an indicator fulfilling the same purpose has been added to the top of the dispenser.

- ### Teleporters
    Teleporters have custom models & animations. Additionally, even though players don't collide with each other in this game, telefragging was still added (if a player is standing on a non-friendly teleporter exit and someone comes through it, the player in question dies immediately)

- ### Switching melee weapons
    Dropping a wrench (or swapping it to a non-wrench melee) will not destroy buildings. This applies in equal capacity to the Gunslinger. However, like in the original game, switching from a regular wrench to the Gunslinger (or vice versa) will detonate one's Sentry. Also note that although it's possible to have buildings and a non-wrench melee, said non-wrench melee will not be able to interact with the buildings (i.e. no repairing, no upgrading, and no restocking Sentry Gun ammo)

    No matter the melee weapon currently equipped, you are always allowed to haul & redeploy your buildings.
