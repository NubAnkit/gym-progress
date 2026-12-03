# Gym App — Full Product Concept

CORE IDEA
A gym app designed around flexible full-body workouts rather than forcing a fixed PPL or weekly routine.

The main idea:
You decide what you want/can do at the gym that day, and the app makes sure you don't accidentally neglect muscle groups over the course of the week.

It should learn from your workout history and eventually recommend what you should do next.

## 1. Workout Logging

You can create a workout and log exercises as you go.

For each exercise:
- Exercise name
- Weight
- Reps
- Number of sets
- Date
- Gym
- Potentially RPE / difficulty later
- Machine settings, when relevant

Example:

Leg Extension
- Setting: 4
- 30 × 10
- 30 × 10

DB Shoulder Press
- 20 × 10
- 20 × 8
- 20 × 5

The app keeps the entire history so you can see how you're progressing.

## 2. Weekly Muscle-Group Coverage

Instead of saying "Today is Tuesday, so you have to do push," the app looks at what you've actually done during the week.

Example:

| Muscle group | This week |
|---|---|
| Chest | ✅ |
| Back | ✅ |
| Shoulders | ✅ |
| Biceps | ✅ |
| Triceps | ✅ |
| Quads | ✅ |
| Hamstrings | ✅ |
| Calves | ✅ |
| Abductors | ✅ |
| Adductors | ⬜ |

The goal isn't necessarily one exercise exactly once per week. It's about making sure important muscle groups get adequate coverage.

## 3. Exercise History + Progression

Every exercise gets its own history.

Example:

DB Shoulder Press
Sept 16
- 20 × 10
- 20 × 8
- 20 × 5

Later:
Sept 23
- 20 × 10
- 20 × 10
- 20 × 8

The app could recognize that you're getting more reps at the same weight.

Eventually show:
- Weight progression
- Rep progression
- Volume
- Sets completed
- Personal bests
- Historical performance

Potential insight:
"You're progressing: 20 lb DB shoulder press increased from 23 total reps → 28 total reps."

## 4. "What Should I Do Next?"

This is the AI portion.

While you're actually at the gym, you could ask:
"What should I do next?"

The app considers:

What you've done today:
- Pull-ups
- Shoulder press
- Bicep curls
- Leg press
- Calf raises

What you've done this week:
Maybe you've already hit:
- Chest
- Back
- Biceps
- Shoulders
- Quads
- Calves

but haven't hit:
- Triceps
- Hamstrings
- Adductors

The recommendation can prioritize one of those.

## 5. Fatigue / Recovery Awareness

The recommendation shouldn't simply be:
"You haven't done chest → do chest."

It should consider what you've recently trained.

If you just did a lot of chest yesterday, it shouldn't immediately tell you to do another heavy chest workout.

Eventually consider:
- Recent exercises
- Muscle groups trained recently
- Sets/reps
- Volume
- Time since last training
- Potential fatigue

## 6. Gym Profiles

You can have multiple Gym Profiles.

Example:

Rutgers Gym
- Squat rack
- Bench
- Dumbbells
- Cable machine
- Leg press
- Pec fly
- etc.

Apartment Gym
- Dumbbells
- Treadmill
- Leg extension
- etc.

The app knows:
"I'm currently at Gym A."

It only recommends exercises that make sense for the equipment available there.

## 7. Gym-Specific Machine Settings

Machine settings aren't necessarily universal.

Example:

Gym A → Leg Extension
- Seat setting: 4

The app remembers that.

When you're at that gym again:

Leg Extension
⚙️ Setting 4

You don't have to remember what setting you used last time.

These settings are attached to the gym + machine, rather than just the exercise.

## 8. Setup Notes Before a Set

The app surfaces setup notes at the right moment.

Example:

Leg Extension

Setting 4

Then you do your set.

Possible future notes:
- Seat: 4
- Back pad: 2
- Pin: 45 lb

This is an in-app feature.

## 9. Equipment-Aware Substitutions

The AI understands that gyms aren't perfect.

Example:
"I need a chest exercise."

If the bench is occupied, instead of being stuck:

Try:
- Pec fly
- Cable chest press
- DB bench

depending on what is actually available.

The app isn't just an exercise database — it's aware of the physical gym environment.

## 10. Minimize Walking Between Floors

The gym has:
- Free weights / dumbbells on one floor
- Machines/cables on another

The app should understand that constantly bouncing between floors is annoying.

Instead of:
DB Bench → Leg Extension → DB Curl → Cable Row → DB Shoulder Press

It could intelligently group:

Free weights
1. DB Bench
2. DB Shoulder Press
3. DB Curl

Move floors

Machines/cables
4. Leg Extension
5. Cable Row
6. Tricep Pulldown

This makes the workout more practical.

## 11. Workout Inactivity Reminder

The app notices when you've stopped logging.

Example:
"Haven't logged a set in ~10 minutes."

Then:
"Still resting?"

If you tap:
"I'm resting"

The timer snoozes.

If you log another set:
Timer resets.

If you end the workout:
Reminder stops completely.

Eventually this could become smarter based on normal rest periods.

## 12. Workout Variety

The app should NOT force a rigid workout template.

It should be able to produce different full-body workouts.

Example:

Monday
- Squat
- DB Bench
- Lat Row
- Leg Curl
- Bicep Curl
- Calf Raise

Wednesday
- Leg Press
- Bench Press
- Pull-Up
- Shoulder Press
- Tricep Pulldown
- Leg Abductor

Friday
- Leg Extension
- Pec Fly
- Lat Pulldown
- DB Curl
- Shrugs
- Calf Raise

All three are different, but the app keeps track of what you've been neglecting.

## 13. The App's "Brain"

Architecture concept:

User
 ↓
Gyms
 ↓
Equipment
 ↓
Exercises
 ↓
Workouts
 ↓
Sets
 ↓
History / Progress
 ↓
AI Recommendation Engine

The AI recommendation engine pulls from all of that.

Conceptually:

What did I do today?
        +
What have I done this week?
        +
What have I done recently?
        +
What equipment is available?
        +
What gym am I at?
        +
What exercises need recovery?
        +
How can I minimize floor changes?
        ↓
"What should I do next?"

## 14. Data Model

User
- id
- name

Gym
- id
- name

Equipment
- id
- gym_id
- name
- type

Exercise
- id
- name
- muscle groups
- equipment requirements

Workout
- id
- user_id
- gym_id
- date
- start/end time

Set
- id
- workout_id
- exercise_id
- weight
- reps
- RPE

Machine Settings
- gym_id
- exercise/equipment
- settings
- notes

This gives you the foundation for everything else.

## 15. MVP vs Later Features

MVP — start here:
1. Create workout
2. Add exercises
3. Log sets/reps/weight
4. Save workout history
5. Weekly muscle-group coverage
6. Exercise progression/history

Phase 2:
7. Gym profiles
8. Equipment tracking
9. Machine settings
10. Setup notes
11. Exercise substitutions
12. Better workout recommendations

Phase 3 / AI:
13. "What should I do next?"
14. Fatigue/recovery consideration
15. Equipment-aware recommendations
16. Floor-change optimization
17. Automatic workout generation
18. Smarter progression recommendations

## The Bigger Idea

The app isn't really just a workout tracker.

It's more like:

"A personal gym assistant that learns how you train and adapts your workout to the gym you're actually standing in."

That's what makes the idea more interesting than simply recreating a basic workout logging app.
