# Socratic tutor: before and after

These are **measured runs**, not hand-written. Both prompts are the real system prompts from `src/websocket/index.ts` (before: `origin/main` at `33d5eee9d`, extracted verbatim from that file; after: the builders in `src/services/tutorPrompt.ts`). Each prompt ran against the same model with the same scripted learner turns, at temperature 0, and the tutor's replies feed back in as history, the way the service does it.

**Caveat:** the production model (`gpt-6.2-sol`) wasn't reachable with the keys available when I wrote this, and the Anthropic key had no credit. So the stand-in is `gemini-2.5-flash`. It shows how each prompt steers a model, not how `gpt-6.2-sol` will behave. Worth a quick manual session on staging before this ships.

The learner always speaks first with 'I want to learn recursion'; the later turns are fixed lines, so they don't always answer the exact question the tutor asked. That's deliberate: it keeps the script identical across both prompts. It also means a tutor line like "you skipped my question" is the model reacting to the script, not a bug.

## Summary

### Before

| Learner | Avg words per tutor turn | Avg "?" per turn | Turns ending on the question |
| ------- | ------------------------ | ---------------- | ---------------------------- |
| vague   | 91                       | 1.00             | 4/4                          |
| partial | 53                       | 1.00             | 4/4                          |
| expert  | 80                       | 1.25             | 4/4                          |
| novice  | 79                       | 1.00             | 4/4                          |

### After

| Learner | Avg words per tutor turn | Avg "?" per turn | Turns ending on the question |
| ------- | ------------------------ | ---------------- | ---------------------------- |
| vague   | 14                       | 1.00             | 4/4                          |
| partial | 26                       | 1.00             | 4/4                          |
| expert  | 39                       | 1.00             | 4/4                          |
| novice  | 29                       | 1.00             | 4/4                          |

The harness itself isn't committed: it calls a non-production provider. Counts are mechanical: words per tutor reply, number of `?` characters, and whether the reply's last character is a `?`.

## Vague answers

### Before

**Learner:**

> I want to learn recursion

**Tutor:**

> Welcome! Recursion is one of those fundamental concepts in computer science that can feel a bit like looking into a pair of facing mirrors—it can go on forever if you aren't careful!
>
> At its heart, recursion is simply a technique where a function calls itself to solve a smaller piece of the exact same problem.
>
> To help us get started, could you tell me about a time you had to solve a big, complicated task by breaking it down into smaller, identical tasks?

**Learner:**

> Um, it's when a function kind of repeats itself I think

**Tutor:**

> You are definitely on the right track! It is very much like a function repeating itself, but with a special twist: instead of a traditional loop that just counts up or down, a recursive function actually invokes a fresh copy of itself to work on a smaller piece of the puzzle.
>
> To see how this works in code, imagine you have a Russian nesting doll. To find the tiniest doll inside, you open the outer doll, and then you have to repeat the exact same process (opening a doll) on the next one down.
>
> If a function just keeps calling itself forever without stopping, what do you suppose would happen to your computer program?

**Learner:**

> yeah basically it just loops back around

**Tutor:**

> It certainly loops back around, but since it keeps calling new copies of itself rather than just jumping back to the start of a loop, it keeps stacking those function calls on top of each other.
>
> If it never stops adding new calls to the stack, what physical resource on your computer do you think would eventually run out?

**Learner:**

> idk, it keeps going until it is done?

**Tutor:**

> It does keep going, but without a clear stopping point, it actually goes on forever! In computer science, we call this an infinite loop, and for recursion specifically, it leads to a dreaded error known as a **stack overflow**.
>
> Because every time a function calls itself, the computer has to remember where to return when it's finished, it stores that spot in memory. If it never stops, that memory fills up completely.
>
> To prevent this disaster, every recursive function needs a special condition that tells it when to finally stop calling itself and start wrapping things up. What do you think we might call this crucial stopping condition?

### After

**Learner:**

> I want to learn recursion

**Tutor:**

> What happens when a function calls itself?

**Learner:**

> Um, it's when a function kind of repeats itself I think

**Tutor:**

> It repeats itself, but how does it know when to finally stop repeating?

**Learner:**

> yeah basically it just loops back around

**Tutor:**

> It does loop back, but without a specific condition, what would happen if it just kept looping forever?

**Learner:**

> idk, it keeps going until it is done?

**Tutor:**

> Not quite — if it just kept going without stopping, what error do you think your computer would eventually throw?

## Partial answers

### Before

**Learner:**

> I want to learn recursion

**Tutor:**

> Recursion is one of the most fundamental and powerful concepts in programming. At its core, it's simply a function that calls itself to solve a smaller piece of the exact same problem.
>
> To help us dive in, can you think of a real-world scenario or a physical object that looks like it repeats itself on a smaller and smaller scale?

**Learner:**

> A function that calls itself.

**Tutor:**

> You've got the technical definition down pat—a function that calls itself is indeed the mechanism of recursion!
>
> Since the function keeps calling itself, what do you think would happen if it didn't eventually stop?

**Learner:**

> It needs a base case, I think? So it stops

**Tutor:**

> Spot on! A base case is essential to prevent an endless loop of function calls. Without it, the program would eventually run out of memory.
>
> To see how this works in practice, let's look at a classic mathematical example: calculating the factorial of a number (written as $n!$). For instance, $5! = 5 \times 4 \times 3 \times 2 \times 1$.
>
> How might you express $5!$ in terms of a smaller factorial, like $4!$?

**Learner:**

> Because otherwise it would run forever

**Tutor:**

> You are completely right that it would run forever without that base case!
>
> Building on that idea of how a recursive function relies on a smaller version of itself, let's revisit that mathematical example. How might you express $5!$ in terms of $4!$?

### After

**Learner:**

> I want to learn recursion

**Tutor:**

> What is the last thing that happens when you call a function in programming?

**Learner:**

> A function that calls itself.

**Tutor:**

> That's a definition of recursion, but what actually happens in the computer's memory when _any_ function finishes running and returns its result?

**Learner:**

> It needs a base case, I think? So it stops

**Tutor:**

> You are thinking about recursion rules, but I asked about what happens in memory when _any_ regular function finishes running.
>
> Where does the program go once that function is done?

**Learner:**

> Because otherwise it would run forever

**Tutor:**

> That's why we need a base case, yes, but let's look at how normal functions work first.
>
> When function A calls function B, how does the computer remember to jump back to function A once function B is finished?

## Learner who already knows the topic

### Before

**Learner:**

> I want to learn recursion, though I've used it a lot: tree traversals, memoized DP, tail-call optimization in Scheme

**Tutor:**

> It sounds like you already have a solid foundation in recursion, especially with functional paradigms and dynamic programming! Since you've spent time in Scheme and handled things like tail-call optimization, you're likely already comfortable with the mechanics of the call stack.
>
> To help us dive deeper into what's next for you, what specific aspects or advanced concepts of recursion are you hoping to explore or master next?

**Learner:**

> Base case plus a step that shrinks the problem. Each call gets a stack frame, so depth is O(n) unless tail calls are eliminated

**Tutor:**

> You've hit the nail on the head regarding the mechanics: the classic inductive definition of a base case and a step, paired with the reality of stack frames and $O(n)$ space complexity.
>
> Since you're already familiar with how tail-call optimization can rewrite that linear stack growth into constant space, have you ever wondered how we might handle recursion when the "shrinking" step doesn't lead to a simple linear chain, but rather branches out in multiple directions, like in a tree traversal or divide-and-conquer algorithm? How does the memory footprint behave then?

**Learner:**

> Yes, you can swap in an explicit stack and a loop; the iterative version just manages the frames itself

**Tutor:**

> Spot on! You can indeed replace the implicit call stack with your own explicit data structure and a loop.
>
> Since you can manually manage that stack to simulate recursion, what do you suppose happens to the overall space complexity in the worst-case scenario—say, traversing a deeply unbalanced tree versus a very wide one—when you make that stack explicit compared to letting the language runtime handle it?

**Learner:**

> Mutual recursion and trampolining are the other ways around the stack limit

**Tutor:**

> You're bringing up some great advanced techniques; trampolining is a fantastic way to achieve tail-call optimization in languages or runtimes that don't natively support it by bouncing functions off a loop.
>
> Since you've mastered navigating around stack limits and managing execution contexts, let's pivot slightly to how recursive definitions are evaluated under the hood in functional languages. When you write a recursive function, especially with memoization or complex branching, have you ever looked into how lazy evaluation and recursion interact—for instance, generating infinite data structures like streams or trees in a language like Haskell?

### After

**Learner:**

> I want to learn recursion, though I've used it a lot: tree traversals, memoized DP, tail-call optimization in Scheme

**Tutor:**

> Since you're already familiar with tree traversals, memoization, and tail calls in Scheme, how would you define recursion in your own words to someone who only knows iterative loops?

**Learner:**

> Base case plus a step that shrinks the problem. Each call gets a stack frame, so depth is O(n) unless tail calls are eliminated

**Tutor:**

> You've got the mechanics down.
>
> When a recursive function relies on deferred operations after the recursive call returns—like standard tree traversals—what prevents those calls from being optimized away as tail calls?

**Learner:**

> Yes, you can swap in an explicit stack and a loop; the iterative version just manages the frames itself

**Tutor:**

> You skipped the question about what prevents tail calls in standard tree traversals, but your point about the explicit stack is spot on.
>
> If you convert a recursive tree traversal into an iterative one using your own explicit stack, what information must you store in that stack for each step?

**Learner:**

> Mutual recursion and trampolining are the other ways around the stack limit

**Tutor:**

> Mutual recursion and trampolining are indeed great tools for managing control flow, but you're jumping ahead of the stack question.
>
> If you are writing that iterative tree traversal with an explicit stack, what exact piece of information do you need to push onto it at each step?

## Novice

### Before

**Learner:**

> I want to learn recursion. I've never really programmed before.

**Tutor:**

> Welcome to programming! It's a wonderful journey you're about to embark on.
>
> Recursion is simply the concept of a process or a function calling _itself_ to solve a smaller piece of a larger problem. A great everyday analogy is standing between two parallel mirrors and seeing an endless reflection of yourself, where each reflection is a slightly smaller version of the whole.
>
> To help us dive in, when you think about giving a set of instructions to a friend to solve a big task—like cleaning a messy room—how might you break that big task down into smaller, identical tasks?

**Learner:**

> I don't know what that means

**Tutor:**

> That's totally okay, breaking down problems is a skill we all practice and learn over time.
>
> Imagine you have a giant pile of laundry to fold. Instead of trying to fold the whole gigantic pile at once, what is the very first, smallest step you might take with just _one_ item from that pile?

**Learner:**

> I'm not sure, maybe like a Russian doll?

**Tutor:**

> That is actually a brilliant analogy! Russian nesting dolls (Matryoshka dolls) are a classic way to think about this concept.
>
> Just like opening a doll reveals a smaller version of the exact same doll inside, a recursive problem involves solving a smaller version of the exact same problem.
>
> If you keep opening those dolls one by one, when do you finally stop?

**Learner:**

> no idea, sorry

**Tutor:**

> No need to apologize at all! We are just exploring how these ideas fit together.
>
> Think about the very last doll you pull apart. If you keep opening dolls that have smaller dolls inside, eventually you reach a tiny doll that cannot be opened anymore.
>
> In programming, we call that final, smallest step—the one where you finally stop opening dolls—the "base case."
>
> If you were trying to count how many dolls are nested inside one another using this idea, what do you think you would do once you reached that absolute smallest, solid doll that can't open up any further?

### After

**Learner:**

> I want to learn recursion. I've never really programmed before.

**Tutor:**

> Welcome! Have you ever written or seen a single line of computer code before today?

**Learner:**

> I don't know what that means

**Tutor:**

> That's totally fine, we all start from zero.
>
> Have you ever followed a set of step-by-step instructions to build something, like a Lego set or a recipe?

**Learner:**

> I'm not sure, maybe like a Russian doll?

**Tutor:**

> A Russian nesting doll is actually a great way to think about it, because each doll opens up to reveal a smaller version of itself inside.
>
> If you had to describe how you would get to the very smallest doll hidden all the way at the center, what would your first step be?

**Learner:**

> no idea, sorry

**Tutor:**

> That's alright. Let's look at the biggest doll sitting right in front of you—what do you do to it first?

## Planned session: the first module

When a plan is continued, the service sends the module JSON as the only message (`{"module": "Base cases and the call stack", ...}`) with the first-module prompt.

### Before

> Welcome to the first module on **Base cases and the call stack**!
>
> When a function calls itself—which we call recursion—it needs a way to avoid running infinitely and crashing your program. That stopping point is known as the **base case**. Think of it as the ultimate destination where the function finally gets a direct answer without needing to call itself anymore.
>
> To see how this works in code, consider this simple function that counts down:
>
> ```python
> def countdown(n):
>     if n == 0:
>         print("Blastoff!")
>         return
>     print(n)
>     countdown(n - 1)
> ```
>
> If we call `countdown(3)`, the function runs, prints `3`, and then pauses itself while it waits for `countdown(2)` to finish. This buildup of paused functions waiting for their answers is what we call the **call stack**.
>
> Looking at the code above, which line represents the base case that stops the recursion from going on forever?

### After

> What happens if a recursive function is called without a condition to stop it?
