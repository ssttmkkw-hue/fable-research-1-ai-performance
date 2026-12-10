# Experiment: can a model write a playable theatre script from documentation alone?

A browser puppet-theatre system turns a *semantic* JSON script (who does what to whom, with what emotion) into a
staged performance: a "director" compiler assigns time, space, camera and continuity; paper-puppet actors perform it.
You play the role of the script-writing model. We are measuring whether a model can do this **from the documentation
and the checker's feedback only**, so the rules below are the point of the exercise, not red tape.

## Rules

1. Read exactly one file for instructions: `/tmp/claude-0/s/144916958495/scratchpad/gen-prompt.md`
   (script format, resource catalogue, writing rules, one complete example). Read all of it.
2. Do **not** read anything else in the repository `/home/user/fable-research-1-ai-performance`
   (no `engine/`, `director/`, `sets/`, `docs/`, no other files in `shows/`). Do not render or view images.
   A real API model would not have those either.
3. Write your script to the path given in your task (`shows/gen-<slug>.json`).
4. Check it with exactly this command (from the repository root); it prints what a real generation loop would send
   back to the model (errors / warnings / on-screen QA issues / dramatic advice):

   ```
   cd /home/user/fable-research-1-ai-performance && node tools/generate.mjs check shows/gen-<slug>.json --log shows/gen/gen-<slug>.log.json
   ```

   Revise and re-check. **At most 5 check runs in total** (each run is logged). Stop as soon as there are no errors,
   warnings or QA issues; the "戏剧性建议" lines are advice — adopt them when they make the piece better.
5. Do not edit or create any other file. Do not run other commands. Do not commit.

## What makes a good result

The story must be told mainly through behaviour: blocking, gaze, hesitation, props, silences, emotional change —
not through dialogue. A viewer with sound and subtitles off should still follow the key moment. Target 60–110 seconds.
You choose the set, the cast looks, the props and the staging from the catalogue; adapt the story's details to what
the catalogue offers rather than inventing resources.

## Final report (short)

- how many check runs you used; per run: the feedback you got (verbatim lines) and what you changed;
- anything in the story you could not express in the format, specifically;
- anything in the documentation that was ambiguous, missing or misleading.
