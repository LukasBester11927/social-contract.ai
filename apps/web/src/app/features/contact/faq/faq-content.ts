/**
 * The frequently asked questions, as static content.
 *
 * Here rather than in `content_page` because nothing yet lets an analyst edit
 * them, and an eight-item list that changes twice a year does not justify an
 * endpoint of its own. Moving them into `content_page` later is a swap of this
 * constant for a fetch; the component reads a list either way.
 */

export interface FaqAnswerPart {
  readonly text: string;
  /** When set, the text is rendered as a link to this route. */
  readonly path?: string;
}

export interface FaqItem {
  /** Stable, and used in the DOM ids that tie a question to its answer. */
  readonly id: string;
  readonly question: string;
  /** One entry per paragraph, each made of text and link parts. */
  readonly answer: readonly (readonly FaqAnswerPart[])[];
}

export const FAQ_ITEMS: readonly FaqItem[] = [
  {
    id: 'what-is-social-contract',
    question: 'What is social-contract.ai?',
    answer: [
      [
        {
          text: 'social-contract.ai is a South African GovTech platform that uses big data and advanced technologies to strengthen governance and improve the relationship between government, business and citizens.',
        },
      ],
      [
        {
          text: 'The platform brings together public data, governance information, economic indicators and citizen experience to provide a clearer picture of how municipalities are performing and where improvement is needed.',
        },
      ],
    ],
  },
  {
    id: 'what-is-sci',
    question: 'What is the Social Contract Index?',
    answer: [
      [
        {
          text: 'The Social Contract Index (SCI) is the data and measurement framework at the centre of social-contract.ai.',
        },
      ],
      [
        {
          text: "It tracks municipal performance across a wide range of governance, financial, economic, infrastructure and quality-of-life indicators. This allows performance to be measured consistently over time and compared across South Africa's municipalities.",
        },
      ],
    ],
  },
  {
    id: 'technology-and-governance',
    question: 'How does social-contract.ai use technology to improve governance?',
    answer: [
      [
        {
          text: 'social-contract.ai brings fragmented information together into a single digital platform and uses data analytics, automation and advanced AI technologies to turn that information into practical intelligence.',
        },
      ],
      [
        {
          text: 'The objective is not simply to collect more data. It is to help decision-makers identify problems earlier, track whether interventions are working, improve accountability and make better evidence-based decisions.',
        },
      ],
    ],
  },
  {
    id: 'access-and-client-portals',
    question: 'Who can access the platform and what are the client portals?',
    answer: [
      [
        {
          text: 'Some social-contract.ai information is publicly accessible. Registered clients and members receive secure login access to more detailed dashboards, data, analysis and publications.',
        },
      ],
      [
        {
          text: 'Client portals are designed to provide municipalities, businesses and other institutional partners with information relevant to their organisation and the places in which they operate or invest.',
        },
      ],
    ],
  },
  {
    id: 'membership',
    question: 'What does membership include?',
    answer: [
      [
        {
          text: 'Membership provides ongoing access to the social-contract.ai ecosystem rather than a once-off report.',
        },
      ],
      [
        {
          text: 'Depending on the membership, this can include access to municipal intelligence, dashboards, benchmarking, publications, data updates, research and other analytical tools developed through the platform.',
        },
      ],
    ],
  },
  {
    id: 'publications',
    question: 'What publications does social-contract.ai produce?',
    answer: [
      [
        {
          text: 'social-contract.ai publishes research that turns its growing municipal dataset into useful intelligence about governance, municipal performance, economic competitiveness, investment conditions, infrastructure, service delivery and quality of life in South Africa.',
        },
      ],
      [
        {
          text: "Publications will include municipal and provincial analysis, thematic research, benchmarking studies and national reports, including rankings and analysis of South Africa's leading municipalities.",
        },
      ],
    ],
  },
  {
    id: 'ecosystem',
    question: 'Who is part of the social-contract.ai ecosystem?',
    answer: [
      [
        {
          text: "The platform is designed to connect the institutions that collectively shape South Africa's development: municipalities, provincial and national government, businesses, investors, financial institutions, development finance institutions, universities, researchers, civil society and citizens.",
        },
      ],
      [
        {
          text: 'Each sees a different part of the same system. Technology allows social-contract.ai to connect those perspectives and build a stronger shared evidence base for decision-making.',
        },
      ],
    ],
  },
  {
    id: 'ultimate-goal',
    question: 'What is social-contract.ai ultimately trying to achieve?',
    answer: [
      [
        {
          text: 'The objective is better governance through better information, greater transparency and stronger accountability.',
        },
      ],
      [
        {
          text: 'social-contract.ai is building the technological and data infrastructure needed to understand what is happening at local level, identify where institutions are succeeding or failing, connect government with the wider economic and social ecosystem, and help direct attention and resources toward measurable improvement.',
        },
      ],
      [
        {
          text: 'The long-term ambition is straightforward: use data and technology to help build more capable, accountable and responsive government, and in doing so strengthen the social contract in South Africa.',
        },
      ],
    ],
  },
];
