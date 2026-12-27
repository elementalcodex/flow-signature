# US QWERTY keyboard geometry

`KeyboardGeometry` models 26 letters and the semicolon position. The center of Q
is (0, 0). One unit represents the spacing between neighboring key centers in
a row. Each row starts at the listed x offset and increments x by one per key.
Positive y runs down the keyboard. These are idealized coordinates.

| Row in order | First x | y | Conventional finger assignments in order |
| --- | ---: | ---: | --- |
| Q W E R T Y U I O P | 0 | 0 | LP LR LM LI LI RI RI RM RR RP |
| A S D F G H J K L ; | 0.25 | 1 | LP LR LM LI LI RI RI RM RR RP |
| Z X C V B N M | 0.75 | 2 | LP LR LM LI LI RI RI |

The first letter of a finger code denotes left or right hand. The second
denotes pinky (P), ring (R), middle (M) or index (I). These assignments are
instructional conventions. Keyboard events cannot establish actual finger usage.

Distance is √((x₂ − x₁)² + (y₂ − y₁)²) in key units. The relationship check
first identifies repeated keys, then opposite hands, then different keys
assigned to one finger, then different fingers of the same hand.
For example, L at (8.25, 1) and semicolon at (9.25, 1) are one unit apart.
P at (9, 0) and semicolon share the conventional right pinky assignment.

## Physical codes and logical input

Geometry uses physical `KeyboardEvent.code` values such as `KeyL` and
`Semicolon`. The legacy `letter` property and transition labels show US
reference legends. Both colon and semicolon can originate at `Semicolon`.
The typing engine compares the actual logical `KeyboardEvent.key` to the
target, so a colon fails a semicolon target. Other layouts can produce different
characters at the same physical positions.

The spacebar spans multiple positions. It has no modeled center or assigned
finger. Spaces still participate in typing and timing. A transition involving
an unmapped code has no geometry. The whole-session analyzer can now include
paired semicolon-position strokes, including incorrect attempts, in geometric
features. Literary corpus analysis and optimization still use adjacent English
letters only. Distances describe key positions, not measured hand travel.
