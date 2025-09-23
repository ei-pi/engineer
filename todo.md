[x] Building levels
[x] Status Effects
  [x] Crit boosted
    [x] Damage code
      [x] Non-player entities immune to crits
      [x] Immune to self-sourced crits
    [x] Art
      [x] Electricity effects
    [x] Visual code
      [x] Weapon crackle
      [x] Weapon appearance (tint? overlay?)
      [x] Projectile crackle
      [x] CRITICAL HIT! text
  [x] Minicrit boosted
    [x] Damage code
    [x] Visual code
      [x] Slight weapon tint
      [x] MINI-CRIT text!
  [x] Marked for Death
    [x] Damage code
    [x] Visual code
  [x] Bleeding
    [x] Damage code
    [x] Bleed sources & stacking
    [x] Mark weapons as inflicting bleed
    [x] Visual effect
  [x] Fire
    [x] Damage code
    [x] Fire is remedied by using any healing item
    [x] Water extinguishes fire after 1 second
    [x] Mark weapons as inflicting afterburn
    [x] Visual effect
[x] Sentry Gun
  [x] Level 1
    [x] Create sentry entity
    [x] Firing sequence (spawn bullet)
    [x] Firing animation
    [x] Idle routine
    [x] Turn speed limit
    [x] Aiming
    [x] Line-of-sight
    [x] Better bullet saturation
  [x] Level 2
    [x] Create level 2 entity
    [x] Firing sequence (alternate barrels)
    [x] Ensure proper barrel animation
    [x] Animate ammo belts
  [x] Level 3
    [x] Create level 3 entity
    [x] Rockets
    [x] Rocket reloading animation
  [x] Residue
    [x] Level 1
    [x] Level 2
    [x] Level 3
  [x] Killfeed & kill credit
    [x] Draw killfeed icons
      [x] Level 1
      [x] Level 2
      [x] Level 3
    [x] Killfeed code
    [x] Grant kill credit to owner
    [x] Wrangler kills
[x] Dispenser
  [x] Level 1
    [x] Create dispenser entity
    [x] AoE healing
      [x] Reduced healing for targets on fire
      [x] Extinguish fire after 1 second of direct healing
    [x] AoE ammo
    [x] AoE metal
    [x] Make metal count update
      [x] Metal generation every 5 seconds
      [x] Client-side gauge
    [x] Healing beam
  [x] Level 2
  [x] Level 3
[x] Secondaries
  [x] Alt-fire support
  [x] Wrangler
    [x] Art
      [x] Loot image
      [x] World image
      [x] Killfeed image
    [x] Code
      [x] Take manual control of sentry
      [x] Double fire rate
      [x] Alt-fire fires rockets for level 3's
      [x] Show rocket count as reserve ammo
        [x] Fix ammo display bug
      [x] Make fired rockets explode at the cursor
      [x] Rockets reload faster
      [x] Targeting laser
      [x] Wrangler shield (visual)
      [x] Wrangler shield (protection)
      [x] Sentry disabled for 3 seconds
        [x] Art
          [x] Disabled Level 1
          [x] Disabled Level 2
          [x] Disabled Level 3
        [x] Sprite swap logic
      [x] Allow Wrangler to be used when out of ammo
      [x] Always send Wrangled sentries to clients
      [x] Different bullet type for wrangled sentries
        [x] Spread for wrangled bullets
  [x] Short Circuit
    [x] Art
      [x] Loot image
      [x] World image
      [x] Killfeed image (Primary)
      [x] Killfeed image (Alt)
    [x] Code
      [x] Primary fire
        [x] Metal cost
        [x] Tiny yellow taser
      [x] Alt fire
        [x] Metal cost
        [x] Basic projectile
          [x] Player penetration
          [x] Explosion on-death
        [x] Projectile-deleting power
          [x] Show deleted bullet client-side
          [x] Delete grenades
          [x] Explodes when colliding with enemy Short Circuit ball
        [x] Attribute kill credit to alt-fire
      [x] Convert all Crits to Mini-crits
[x] HUD
  [x] Show metal count
    [x] Diff
  [x] Show Revenge Crits
  [x] Show Buildings
    [x] General HUD
      [x] Basic HTML markup
      [x] Basic CSS positioning
    [x] HUD code
      [x] General
        [x] Show HUD only if player has a wrench or a building
        [x] "Building not built" message
        [x] Building level
        [x] Building health
        [x] Repair notice
        [x] Construction progress
        [x] Change image based on team
      [x] Sentry
        [x] Bullet count
        [x] Kill count
        [x] Change image on upgrade
        [x] Upgrade progress (lvl 1 & 2)
        [x] Rocket count (lvl 3)
        [x] fix wrangler reserve ammo
      [x] Mini-sentry
        [x] Change image
        [x] No upgrade bar
      [x] Dispenser
        [x] Upgrade progress (lvl 1 & 2)
        [x] Metal available
      [x] Teleporter
        [x] Upgrade progress (lvl 1 & 2)
        [x] Recharge level
        [x] Teleport count
  [x] An actual HUD for creating/destroying buildings
    [x] Construction PDA
    [x] Destruction PDA
[x] Wrenches
  [x] Stock wrench
    [x] Basic melee
      [x] Art
        [x] Loot
        [x] Killfeed
      [x] Code
        [x] Schema entry
        [x] Animation
    [x] Constructing
      [x] Code
        [x] Metal cost
        [x] Progressive healing from 1 hp -> full
          [x] Mini Sentries start at 50 health
        [x] Placement restriction logic
        [x] Construction boosting
    [x] Upgrading
      [x] Upgrade progress
      [x] Teleporters mirror progress & level
      [x] Eureka Effect discount
      [x] Upgrade animation
        [x] Art
          [x] Sentry Gun
            [x] 1 -> 2
            [x] 2 -> 3
          [x] Dispenser
            [x] 1 -> 2
            [x] 2 -> 3
        [x] Code
          [x] Animation logic
            [x] Wrangler shield proper interp
            [x] Animation zero'ing
    [x] Hauling
      [x] Art
        [x] Toolbox
        [x] Killfeed for destroyed hauled buildings
      [x] Code
        [x] Interact key picks up building
        [x] Slowed down while hauling
        [x] Show toolbox
        [x] Prevent swapping weapons
        [x] Destroy building if owner is killed while hauling
        [x] Rescue Ranger
          [x] Pick up buildings at range
          [x] Visual tracer effect
          [x] "line of sight" rescue ranger
          [x] Marked for Death when hauling
        [x] Pressing the fire button redeploys the building
    [x] Redeploying
      [x] Redeployed buildings heal back to the health they had when picked up
      [x] Redeployment boosting
      [x] Upgrade animations
      [x] Custom blueprints per level
    [x] Restoring ammo
      [x] Hitting w/ wrench restores ammo
      [x] Give sentries limited ammo
    [x] Metal spending priority
    [x] Teleporter repair tunneling
  [x] Australium Wrench
  [x] Southern Hospitality
    [x] Art
      [x] Loot
      [x] Killfeed
    [x] Bleed on-hit
    [x] Killfeed for bleed & afterburn
      [x] By default, show icon next to weapon
      [x] Allow weapons to specify an override for bleed/afterburn
    [x] Fire vulnerability
  [x] Jag
    [x] Schema entry & animation
    [x] Repair penalty
  [x] Eureka Effect
    [x] Schema entry & animation
    [x] Reload teleports to exit (with delay, give visual indicator)
  [x] Gunslinger
    [x] Basic melee
    [x] Health boost
    [x] Mini-sentry
    [x] Triple punch
[ ] Misc. (usually bug) stuff lol
  [x] (fix) Solo teleporters can't be upgraded
  [x] Fix warnings in console about upgrade spam when redeploying teles
  [x] Fix lvl 1 dispenser bar thingy
  [x] how are sentries leaving random things all over the place
    [x] it still happens rarely when across layers, man i love the layer system
    [x] and also randomly on the same layer—i think related to objects being created/deleted from view?
  [x] how are the bots picking up their sentry from 10 miles away
  [x] Make building gibs fade after some time
  [x] Teleporter trail & particles
  [x] Show building deaths in killfeed
  [x] Fix airdrops destroying buildings
  [x] Gas deals damage against buildings
  [x] Dispensers don't heal in gas and don't heal downed players
  [x] Friendly building collisions
  [x] Sentry gun redeployment doesn't replenish ammo
  [x] Glow for friendly FFA buildings
  [x] Remove team neutral
  [x] Particles for healing buildings
  [x] Buildings take reduced damage from explosions (separate multiplier for buildings)
  [ ] Building placement across layers
  [x] (fix) moving level 1 buildings shows construction rigging
  [x] (fix) building hud persisting during games
  [x] different sounds for wrench hits onto buildings, both those that "did work" and those that didn't
  [x] Cow Mangler charge shot delay + effects
  [x] Cow Mangler charge shot line of fire
  [x] Short Circuit ball explodes on enemy buildings
  [x] Show clearance hitbox for placing buildings
  [x] Self-damage resistance for pipes
  [x] Investigate shooting pipes through walls
  [x] Where the repair indicators at
  [x] Make repair indicator show up for low sentry ammo
  [x] Pills don't break glass
  [x] Redeploying a teleporter pair occasionally doesn't activate them
  [x] Rescue Ranger bolts stick into buildings
  [x] Add alt-attack to binds screen
  [x] Cow Mangler charge shot doesn't trigger reload
  [x] Explosions can set teammates on fire
  [x] Dispensers can instantly extinguish fire
  [x] Disciplinary Action doesn't work in non-solo
  [x] When redeploying an upgraded building, use the correct max hp for the hud bar
  [x] Teleporter recharge doesn't show up in HUD
  [x] Building one tele with E.E. and the other without
  [x] Crit Grenade Launcher creates bullets that live forever
  [x] Investigate using the bloom filter to give nicer visual indicators for crits (accepted)
  [x] Don't tint toolboxes and PDAs! (crit-boosting)
  [x] Grenade launcher pipe fix
  [x] Bleed & afterburn kills (AGAIN)
  [x] Unify gamemode export
  [ ] Misc. balancing stuffs
    [ ] Dispenser rock
    [ ] Dispenser healing w/ armor
    [x] Destroying buildings gives metal based on level
    [x] Smokes & fire
    [x] Damage resistance against certain weapons
    [ ] Buildings from dead & disconnected players
    [ ] Breaking metal obstacles with melee grants metal?
    [x] Shift damage of explosive projectiles to be 100% based on the explosion
[ ] Bot stuff
  [ ] Behaviors
    [x] Healing
      [x] Passive
      [x] Active
    [x] Maintaining opposition
      [x] Circles
      [x] Rectangles
      [x] Hide yourself in such a way that your body is not exposed (not just center mass)
      [x] Check trigger reaction stuff again
      [ ] Healing makes bots give up opposition because they are slow
    [ ] Noslow
    [ ] One shots, kill intervals
    [ ] Avoiding grenades
    [ ] Avoiding explosives
  [ ] Bugs
    [x] When in S&D, bots sometimes get stuck infinitely trying to repath
    [x] Bots shoot themselves through doors
    [ ] Bots spray at metal objects, hitting themselves
    [ ] Infinite loop
    [ ] RetreatPath crash (segment count mismatch)
    [ ] Other path crash (A*)
    [ ] Repath hell during S&D
    [x] Reload actions stall, never exiting
    [x] RTC for reloading guns usually doesn't work
[ ] Sounds
  [ ] Weapons
    [ ] Primaries
      [x] Shotgun
        [x] Firing
        [x] Reloading
        [x] Switch
      [x] Panic Attack
        [x] Firing
        [x] Reloading
        [x] Switch
      [x] Frontier Justice
        [x] Firing
        [x] Reloading
        [x] Switch
      [x] Widowmaker
        [x] Firing
        [x] Reloading
        [x] Switch
      [x] Rescue Ranger
        [x] Firing
        [x] Reloading
        [x] Switch
      [x] Pomson 6000
        [x] Firing
        [x] Reloading
        [x] Switch
      [ ] Flare Gun
        [x] Firing
        [ ] Reloading
        [ ] Switch
      [ ] Grenade Launcher
        [ ] Firing
        [ ] Reloading
        [ ] Switch
    [x] Secondaries
      [x] Pistol
        [x] Firing
        [x] Reloading
        [x] Switch
      [x] Wrangler
        [x] Switch
      [x] Short Circuit
        [x] Firing (primary)
        [x] Firing (alt)
        [x] Switch
        [x] Zap
    [ ] Melees
      [x] Wrench-like
        [x] Building hit ("did work")
        [x] Building hit ("no work")
      [ ] Disciplinary Action
        [ ] Attacking
        [ ] Switch
  [ ] Buildings
    [ ] Teleporter
      [ ] Idle
      [ ] Teleporting
      [ ] Recharging
    [ ] Sentry
      [x] Idle beep
        [x] Level 1
        [x] Level 2
        [x] Level 3
        [x] Mini sentry
      [x] Target alert
        [x] Normal
        [x] Personal
      [x] Firing sound
      [x] Rocket fire
      [x] Rocket explosion
      [ ] Rocket reload
    [ ] Dispenser
      [ ] Healing sound
      [ ] Resupply sound
  [ ] Status effects
    [ ] Critical hits
      [ ] Crackle
      [ ] Hit sound
    [ ] Fire
      [ ] Woosh
      [ ] Extinguish
[ ] Fun stuff
  [x] Telefragging
  [x] Teleporter bread
  [x] Other weapons
    [x] Holy Mackerel
    [x] Cow Mangler 5000
    [x] Neon Annihilator
    [x] Axtinguisher
    [x] Disciplinary Action
    [x] Flare Gun
    [x] Ullapool Caber
    [x] Crusader's Crossbow
    [x] Golden Frying Pan
    [x] Grenade Launcher
  [ ] Engie skin
    [ ] HOLY FUCKING SHIT IS THAT UNCLE DANE
      [ ] Unusual effect