from app.domain.problems import render_prompt

SQUARE = "For f(x) = (x - {c})^2, what is f'(x) at x = {x0}?"


def test_positive_center_keeps_the_minus_form():
    assert "(x - 3)^2" in render_prompt(SQUARE, {"c": 3, "x0": 5})


def test_negative_center_reads_as_plus_not_double_minus():
    text = render_prompt(SQUARE, {"c": -2, "x0": 4})
    assert "(x + 2)^2" in text
    assert "- -" not in text


def test_zero_center_is_written_as_x_squared_form():
    assert "(x - 0)^2" in render_prompt(SQUARE, {"c": 0, "x0": 4}) or "x^2" in render_prompt(SQUARE, {"c": 0, "x0": 4})


def test_other_placeholders_are_untouched():
    out = render_prompt("At x = {x0} the gradient is {g} and the learning rate is {lr}.", {"x0": -4, "g": 3, "lr": 0.25})
    assert out == "At x = -4 the gradient is 3 and the learning rate is 0.25."


def test_fractional_negative_center():
    assert "(x + 1.5)^2" in render_prompt(SQUARE, {"c": -1.5, "x0": 2})
