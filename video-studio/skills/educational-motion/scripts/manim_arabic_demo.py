"""Manim template: Arabic educational scene (no LaTeX required).

manim -ql manim_arabic_demo.py ArabicLesson   # proxy 480p15
manim -qh manim_arabic_demo.py ArabicLesson   # 1080p60
"""
from manim import (Scene, Text, Axes, VGroup, Create, Write, FadeIn, FadeOut, Transform, Indicate,
                   UP, DOWN, LEFT, RIGHT, BLUE, TEAL, WHITE, YELLOW, config)

config.background_color = "#07162D"
AR = "Cairo"


class ArabicLesson(Scene):
    def construct(self):
        title = Text("الدالة التربيعية", font=AR, weight="BOLD", font_size=64, color=WHITE)
        sub = Text("y = x² - 2", font="IBM Plex Sans Arabic", font_size=44, color=TEAL).next_to(title, DOWN)
        self.play(Write(title), run_time=1.2)
        self.play(FadeIn(sub, shift=UP * 0.3))
        self.wait(0.8)
        self.play(VGroup(title, sub).animate.scale(0.6).to_edge(UP))

        axes = Axes(x_range=[-3, 3, 1], y_range=[-3, 6, 1], x_length=7, y_length=4.6,
                    axis_config={"color": "#7387A3"}).shift(DOWN * 0.6)
        graph = axes.plot(lambda x: x ** 2 - 2, color="#02CFF3", stroke_width=6)
        self.play(Create(axes), run_time=1.2)
        self.play(Create(graph), run_time=1.6)
        dot = axes.coords_to_point(0, -2)
        label = Text("أقل قيمة: ‎-2", font=AR, font_size=32, color=YELLOW).move_to(dot).shift(RIGHT * 2 + DOWN * 0.2)
        self.play(FadeIn(label, shift=LEFT * 0.3), Indicate(graph))
        self.wait(1)

        recap = VGroup(*[Text(t, font=AR, font_size=36, color=WHITE) for t in
                         ["١. شكلها منحنى على شكل حرف U", "٢. أقل نقطة اسمها الرأس", "٣. الرأس هنا عند (0، -2)"]])
        recap.arrange(DOWN, aligned_edge=RIGHT, buff=0.35).to_edge(RIGHT).shift(DOWN * 0.4)
        self.play(FadeOut(label), VGroup(axes, graph).animate.scale(0.7).to_edge(LEFT))
        for line in recap:
            self.play(FadeIn(line, shift=LEFT * 0.4), run_time=0.6)
        self.wait(1.5)
