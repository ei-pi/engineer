// TODO integrate these with server commands

// #region Behavior

/**
 * Print info about transitions between bot actions
*/
export const nb_debug_behavior = false;

/**
 * Print info about the downtime system
 */
export const nb_debug_downtime = false;

// #endregion
// #region Bot manager updates

/**
 * How often, in milliseconds, the bot manager should aim
 * to update itself
 */
export const nb_update_frequency = 1;
/**
 * Print debug info about bot update dispatch
 */
export const nb_debug_update = false;
/**
 * The budget for one 'round' of updates, in milliseconds.
 *
 * The manager aims not to overshoot this budget
 * when dispatching updates (in that the time taken for
 * all of the bot updates should remain below this value).
 * If a bot hasn't been updated in `nb_update_max_slide`
 * ticks, the manager will update it anyways if the total
 * time for the current update hasn't exceeded twice this
 * budget.
 *
 * Set to `0` for no limit.
 */
export const nb_update_time_limit = 15;
/**
 * If a bot hasn't been updated in this many ticks in a row,
 * it becomes eligible for "budget bypassing", wherein the
 * manager will allow it to update, even if such an update
 * bypasses the alloted budget (as determined by
 * `nb_update_time_limit`).
 */
export const nb_update_max_slide = 2;

// #endregion
// #region Vision

/**
 * Bots will only see other bots
 */
export const nb_ignore_non_bots = false;
/**
 * Print debug info about bots seeing/losing track of targets
 */
export const nb_debug_vision = false;

// #endregion
// #region Body

/*
    these variables simulate the limited range of mouse movements
    the idea is this: the center of your mousepad corresponds to a certain point on your screen
    this is the "anchor"
    when using a mouse, you recenter it every once in a while to keep things ergonomic
    we attempt to emulate this behavior by comparing the current aim position ("point-of-aim")
    to the anchor. if the deviation is too great, it's as if our "virtual mouse" has gone
    too far from the center of our mousepad, and so we take some time to recenter it

    unlike a first-person shooter, we base the criteria on distance, rather than aim angle
    to not be completely inane, we'll also just be generous and say
    "the bots are all using a high scope", thus making the distance large
*/

// TODO these could vary based on bot difficulty?
/**
 * In units/ms, the maximum speed that this bot's point-of-aim
 * can travel at
 */
export const nb_saccade_speed = 0.5;
/**
 * If the angular velocity is greater than this value (radians/ms),
 * then the bot's aim is not considered to be "steady"
 */
export const nb_aim_steady_max_rate = 0.1;
/**
 * Once our aim is "steady", how long until our aim is considered
 * "settled"? Measured in milliseconds
 */
export const nb_aim_settle_duration = 300;
/**
 * Measured in game units. The distance between the bot's
 * point-of-aim and its "virtual mouse anchor" at which
 * the bot will pause to recenter its "virtual mouse"
 */
export const nb_aim_resettle_distance = 100;
/**
 * How long, in milliseconds, it takes to recenter the bot's
 * "virtual mouse"
 */
export const nb_aim_resettle_time = 300;

// #endregion
// #region Path

/**
 * Print information about the bot's path-following adventures
*/
export const nb_debug_path = false;

/**
 * When getting path data, how far away should a segment's curvature
 * have effect? Specified in game units. Used to calculate curvature
 * at the cursor position.
 */
export const nb_path_segment_influenced_rad = 9;

// #endregion
// #region Cover

/**
 * How long (in milliseconds) bots will remain in cover for, before
 * re-emerging
 */
export const default_cover_wait_time = { min: 1e3, max: 2e3 };

// #endregion
// #region Squad

/**
 * For a bot squad, the distance (in game units) which
 * delimits the squad
 */
export const nb_squad_radius = 18;

// #endregion
// #region Locomotion

/**
 * For a bot squad, the distance (in game units) which
 * delimits the squad
 */
/**
 * Print debug information about the bot's movements
 */
export const nb_debug_locomotion = false;

/**
 * Consider ourselves "stuck" if we haven't moved by
 * this distance (in game units) in a given timeframe
 * (determined by our current movement speed)
 */
export const nb_stuck_radius = 1;

// #endregion
