//! The expression pool: atom expressions and lifted literals the enumeration grows from.

use super::{
    ArtifactShape, BTreeSet, CodingTaskSpec, Fragment, IrNode, IrType, fragment_coverage,
    normalize_pool,
};
use crate::normal_markov::quoted_segment_spans;
use crate::verifiable_task::quantities::{list_separators, quantity_matches};

#[derive(Debug, Clone)]
pub(super) struct Expression {
    pub(super) node: IrNode,
    pub(super) ty: IrType,
    pub(super) fragments: Vec<String>,
    pub(super) coverage: BTreeSet<String>,
    pub(super) depth: usize,
    /// How many comprehensions inside this expression map a constant: a body
    /// that never reads its binder cannot depend on the iteration, so such an
    /// expression is filler for any requirement about the individual items.
    pub(super) constant_maps: usize,
    /// How many slots anywhere in this tree were filled with a text value
    /// where the fragment demands a sequence of a concrete non-text element.
    /// Iterating text as characters is free (the element is unknown or text);
    /// feeding raw text where integers are expected is a guess about what the
    /// iteration produces, and guesses rank below grounded assemblies.
    pub(super) loose: usize,
    pub(super) grounding: Vec<(String, String)>,
    /// Whether this literal was lifted from an example's expected output. Such
    /// an atom carries the answer's vocabulary, not available data: the slot
    /// filter admits it only as the payload of a conditional fragment, never
    /// as a condition operand — otherwise the search would memorize which
    /// example input produced which label instead of deriving the condition.
    pub(super) observation: bool,
}

pub(super) fn atom_expressions(
    spec: &CodingTaskSpec,
    parameters: &[(String, IrType)],
    fragments: &[&Fragment],
    structure_ids: &[String],
) -> Vec<Expression> {
    let mut atoms = parameters
        .iter()
        .map(|(name, ty)| Expression {
            node: IrNode::Parameter {
                name: name.clone(),
                ty: ty.clone(),
            },
            ty: ty.clone(),
            fragments: Vec::new(),
            coverage: BTreeSet::new(),
            depth: 1,
            constant_maps: 0,
            loose: 0,
            grounding: Vec::new(),
            observation: false,
        })
        .collect::<Vec<_>>();
    for fragment in fragments {
        if fragment.signature.is_empty() {
            atoms.push(Expression {
                node: IrNode::Apply {
                    fragment: fragment.id.clone(),
                    arguments: Vec::new(),
                },
                ty: fragment.result.clone(),
                fragments: vec![fragment.id.clone()],
                coverage: fragment_coverage(fragment, structure_ids),
                depth: 1,
                constant_maps: 0,
                loose: 0,
                grounding: vec![(fragment.grounding.clone(), fragment.license.clone())],
                observation: false,
            });
        }
    }
    // A program's declared stdout is the task's own output slot — stated by
    // the task itself, the same class of input as its examples. An
    // output-display structure has nothing else to ground on: a program has
    // no parameters, so the stated output is the only available atom for the
    // display fragment's payload slot. The executable oracle still has to
    // pass it.
    if spec.artifact_shape == ArtifactShape::Program
        && let Some(expected) = &spec.expected_stdout
        && let Ok(text) = serde_json::to_string(expected)
    {
        atoms.push(literal(&text, IrType::Text));
    }
    // Closed programs have no parameter atoms. Alongside the small numeric
    // constants, admit the empty sequence for sequence slots in the ranked
    // neighborhood. It is a typed search base case, never evidence that the
    // request is solved: lowering and the independent oracle still have to pass.
    if spec.artifact_shape == ArtifactShape::Program {
        for ty in fragments.iter().flat_map(|fragment| &fragment.signature) {
            if matches!(ty, IrType::Sequence(_) | IrType::OrderedSequence(_)) {
                atoms.push(literal(super::lowering::neutral_literal(ty), ty.clone()));
            }
        }
    }
    atoms.extend(discovered_literals(spec));
    normalize_pool(&mut atoms, 0, 512);
    atoms
}

pub(super) fn discovered_literals(spec: &CodingTaskSpec) -> Vec<Expression> {
    let mut literals = Vec::new();
    for value in 0..=8 {
        let text = value.to_string();
        literals.push(literal(&text, IrType::Integer));
        literals.push(literal(&text, IrType::Float));
    }
    let prose = spec.requirement_sentences.join(" ");
    for token in prose.split(|character: char| !character.is_ascii_digit() && character != '.') {
        if token.is_empty() {
            continue;
        }
        if token.parse::<u64>().is_ok() {
            literals.push(literal(token, IrType::Integer));
        } else if token.parse::<f64>().is_ok() {
            literals.push(literal(token, IrType::Float));
        }
    }
    let quoted = quoted_literals(&prose);
    for value in &quoted {
        let serialized = serde_json::to_string(value).expect("text literal serializes");
        literals.push(literal(&serialized, IrType::Text));
    }
    // An expected output is the answer, not available data — composing with a
    // whole expected value would memorize the example. What an observation may
    // still contribute is the answer's vocabulary: the label a classification
    // returns. Those atoms are flagged `observation`, and the slot filter only
    // admits them as the payload slots of a conditional fragment — the
    // condition itself must still be discovered from the catalog's sources,
    // so 'accepted' names a branch while `text == 'teal_blue'` can never form.
    for example in &spec.examples {
        for value in quoted_literals(&example.expected) {
            let serialized = serde_json::to_string(&value).expect("text literal serializes");
            let mut atom = literal(&serialized, IrType::Text);
            atom.observation = true;
            literals.push(atom);
        }
    }
    literals.extend(declared_order_mappings(spec));
    let spans = quoted_segment_spans(&prose);
    let associations = spans.iter().enumerate().filter_map(|(index, span)| {
        let end = spans.get(index + 1).map_or(prose.len(), |next| next.start);
        let statement = &prose[span.end..end];
        let quantities = quantity_matches(statement, Some(&spec.prose_language));
        let [quantity] = quantities.as_slice() else {
            return None;
        };
        let value: i64 = quantity.value.parse().ok()?;
        Some((span.text.as_str(), value))
    });
    literals.extend(integer_mapping(associations));
    literals
}

fn declared_order_mappings(spec: &CodingTaskSpec) -> impl Iterator<Item = Expression> + '_ {
    spec.requirement_sentences.iter().filter_map(|sentence| {
        let entries = quoted_segment_spans(sentence);
        if entries.len() < 3
            || !entries.windows(2).all(|pair| {
                only_list_separators(&sentence[pair[0].end..pair[1].start], &spec.prose_language)
            })
        {
            return None;
        }
        integer_mapping(
            entries
                .iter()
                .zip(0..)
                .map(|(span, rank)| (span.text.as_str(), rank)),
        )
    })
}

fn only_list_separators(text: &str, language: &str) -> bool {
    let mut end = 0;
    for (start, next) in list_separators(text, language) {
        if start >= end
            && text
                .get(end..start)
                .is_none_or(|gap| !gap.trim().is_empty())
        {
            return false;
        }
        end = end.max(next);
    }
    end > 0 && text.get(end..).is_some_and(|gap| gap.trim().is_empty())
}

fn integer_mapping<'a>(entries: impl Iterator<Item = (&'a str, i64)>) -> Option<Expression> {
    let mut keys = BTreeSet::new();
    let mut fields = Vec::new();
    for (key, value) in entries {
        if !keys.insert(key) {
            return None;
        }
        let key = serde_json::to_string(key).expect("text literal serializes");
        fields.push(format!("{key}: {value}"));
    }
    (fields.len() >= 2).then(|| {
        literal(
            &format!("{{{}}}", fields.join(", ")),
            IrType::Mapping(Box::new(IrType::Text), Box::new(IrType::Integer)),
        )
    })
}

pub(super) fn literal(text: &str, ty: IrType) -> Expression {
    Expression {
        node: IrNode::Literal {
            text: text.to_owned(),
            ty: ty.clone(),
        },
        ty,
        fragments: Vec::new(),
        coverage: BTreeSet::new(),
        depth: 1,
        constant_maps: 0,
        loose: 0,
        grounding: Vec::new(),
        observation: false,
    }
}

pub(super) fn observed_frequency_limit(spec: &CodingTaskSpec) -> Option<String> {
    use crate::coding::python_signature::split_top_level_commas;

    if spec.examples.len() < 2 || spec.parameters.len() != 1 {
        return None;
    }
    let mut observed = Vec::new();
    for example in &spec.examples {
        let values = example
            .arguments
            .first()?
            .trim()
            .strip_prefix('[')?
            .strip_suffix(']')?;
        let counts = example
            .expected
            .trim()
            .strip_prefix('[')?
            .strip_suffix(']')?;
        let values = split_top_level_commas(values)
            .into_iter()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(frequency_token)
            .collect::<BTreeSet<_>>();
        let pairs = split_top_level_commas(counts)
            .into_iter()
            .map(str::trim)
            .filter(|item| !item.is_empty())
            .collect::<Vec<_>>();
        let width = pairs.len();
        if width > values.len() {
            return None;
        }
        let mut ranked = BTreeSet::new();
        for item in pairs {
            let fields = split_top_level_commas(item.strip_prefix('(')?.strip_suffix(')')?);
            let [value, frequency] = fields.as_slice() else {
                return None;
            };
            let value = frequency_token(value.trim());
            if !values.contains(&value)
                || !ranked.insert(value)
                || frequency.trim().parse::<usize>().ok()? == 0
            {
                return None;
            }
        }
        observed.push((values.len(), width));
    }
    let mut saturated = observed
        .iter()
        .filter(|(distinct, width)| width < distinct)
        .map(|&(_, width)| width);
    let bound = saturated.next()?;
    (bound > 0
        && saturated.next() == Some(bound)
        && observed
            .iter()
            .all(|&(distinct, width)| width == distinct.min(bound)))
    .then(|| bound.to_string())
}

fn frequency_token(token: &str) -> (&str, bool) {
    for delimiter in ['\'', '"'] {
        if let Some(content) = token
            .strip_prefix(delimiter)
            .and_then(|without_open| without_open.strip_suffix(delimiter))
            .filter(|content| !content.contains('\\'))
        {
            return (content, true);
        }
    }
    (token, false)
}

pub(super) fn quoted_literals(text: &str) -> Vec<String> {
    let mut values = Vec::new();
    let mut opening: Option<(char, usize)> = None;
    for (index, character) in text.char_indices() {
        if !matches!(character, '\'' | '"') {
            continue;
        }
        if let Some((delimiter, start)) = opening {
            if delimiter == character {
                values.push(text[start + delimiter.len_utf8()..index].to_owned());
                opening = None;
            }
        } else {
            opening = Some((character, index));
        }
    }
    values
}
