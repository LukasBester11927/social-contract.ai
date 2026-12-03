/**
 * Data lifted out of the client's two scorecard workbooks.
 *
 * Generated once from Kouga_Local_Municipality_SCI_Dashboard_WITH_Progression.xlsx
 * and City_of_Cape_Town_Metro_SCI_Dashboard_2026_27_FORMULA_FIXED_v3.xlsx, then
 * committed. Regenerating it is a manual step, because the workbooks are the
 * client's and there is no pipeline yet: that pipeline is the import, which is
 * a different piece of work.
 *
 * Nothing here is invented. The pillar weights sum to 1 in both models, and
 * the Kouga progression carries five real financial years.
 *
 * Two parts are newer than the workbooks. The pillar names, their order and
 * their one-line definitions are the client's current statement of the
 * index, and the metro weights (12 / 12 / 18 / 13 / 10 / 15 / 10 / 10) are
 * that statement's too: the Cape Town workbook was scored on 14% for audit,
 * 16% for service delivery and 10% for administrative capacity. Its pillar
 * scores are the workbook's, weighted the current way, which is what puts
 * its 2024/25 headline at 8.13 rather than the workbook's 8.10.
 */

export interface WorkbookPillar {
  pillar: string;
  weight: number;
  score: number;
  judgement: string;
}

export interface WorkbookMetric {
  code: string;
  name: string;
  theme: string;
  model: 'metro' | 'local';
  /** Null on the Kouga metrics: that workbook groups by theme, not by pillar. */
  pillar: string | null;
}

export interface WorkbookData {
  /**
   * The register. `description` is the definition the dashboard shows in a
   * pillar's tooltip, so it is written for a resident rather than an analyst.
   */
  pillars: { code: string; name: string; description: string; displayOrder: number }[];
  models: Record<
    'metro' | 'local',
    { code: string; name: string; pillars: { pillar: string; weight: number }[] }
  >;
  metrics: WorkbookMetric[];
  kouga: {
    pillars: WorkbookPillar[];
    header: Record<string, string>;
    metrics: { code: string; score: number | null; evidence: string }[];
    progression: {
      year: string;
      audit: string;
      signal: string;
      overall: number;
      pillars: Record<string, number>;
    }[];
  };
  capetown: {
    pillars: WorkbookPillar[];
    metrics: {
      code: string;
      score: number | null;
      raw: number | null;
      evidence: string;
      source: string;
      interp: string;
    }[];
  };
}

export const workbooks: WorkbookData = {
  pillars: [
    {
      code: 'audit_outcomes',
      name: 'Audit Outcomes',
      description:
        "How clean the municipality's books and reporting are, according to the Auditor-General.",
      displayOrder: 1,
    },
    {
      code: 'procurement_scm',
      name: 'Procurement & Supply Chain Management',
      description:
        'Whether the municipality buys goods and services fairly, competitively and without waste or irregular spending.',
      displayOrder: 2,
    },
    {
      code: 'financial_management',
      name: 'Financial Management',
      description:
        'Whether the municipality can pay its bills, collect revenue and stay solvent over time.',
      displayOrder: 3,
    },
    {
      code: 'administrative_capacity',
      name: 'Administrative Capacity',
      description:
        'Whether it has the people, leadership, systems and plans to run effectively.',
      displayOrder: 4,
    },
    {
      code: 'transparency_accountability',
      name: 'Transparency & Accountability',
      description:
        'How openly it reports, how it is held to account, and how residents are involved.',
      displayOrder: 5,
    },
    {
      code: 'service_delivery',
      name: 'Service Delivery',
      description:
        'Whether residents reliably get water, sanitation, electricity, waste removal and roads, and whether infrastructure is maintained.',
      displayOrder: 6,
    },
    {
      code: 'economic_competitiveness',
      name: 'Economic Competitiveness',
      description:
        'How attractive and supportive the municipality is for business, jobs and investment.',
      displayOrder: 7,
    },
    {
      code: 'spatial_equity',
      name: 'Livability & Equity',
      description:
        'The quality of life residents experience, including poverty, inequality, safety and access to opportunity.',
      displayOrder: 8,
    },
  ],
  models: {
    metro: {
      code: 'metro_2026',
      name: 'Metro scorecard 2026/27',
      pillars: [
        {
          pillar: 'financial_management',
          weight: 0.18,
        },
        {
          pillar: 'audit_outcomes',
          weight: 0.12,
        },
        {
          pillar: 'procurement_scm',
          weight: 0.12,
        },
        {
          pillar: 'service_delivery',
          weight: 0.15,
        },
        {
          pillar: 'administrative_capacity',
          weight: 0.13,
        },
        {
          pillar: 'transparency_accountability',
          weight: 0.1,
        },
        {
          pillar: 'economic_competitiveness',
          weight: 0.1,
        },
        {
          pillar: 'spatial_equity',
          weight: 0.1,
        },
      ],
    },
    local: {
      code: 'local_2026',
      name: 'Local municipality scorecard 2026/27',
      pillars: [
        {
          pillar: 'financial_management',
          weight: 0.25,
        },
        {
          pillar: 'audit_outcomes',
          weight: 0.2,
        },
        {
          pillar: 'procurement_scm',
          weight: 0.2,
        },
        {
          pillar: 'service_delivery',
          weight: 0.2,
        },
        {
          pillar: 'administrative_capacity',
          weight: 0.1,
        },
        {
          pillar: 'transparency_accountability',
          weight: 0.05,
        },
      ],
    },
  },
  metrics: [
    {
      code: 'kg_cash_flow_sustainability',
      name: 'Cash-flow sustainability',
      theme: 'Financial',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_funded_unfunded_budget_position',
      name: 'Funded / unfunded budget position',
      theme: 'Financial',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_operating_surplus_deficit',
      name: 'Operating surplus / deficit',
      theme: 'Financial',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_debt_owed_to_eskom_water_boards',
      name: 'Debt owed to Eskom/water boards',
      theme: 'Financial',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_creditor_payment_compliance',
      name: 'Creditor payment compliance',
      theme: 'Financial',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_revenue_collection_rate',
      name: 'Revenue collection rate',
      theme: 'Revenue',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_debt_impairment_unrecoverable_revenue_risk',
      name: 'Debt impairment / unrecoverable revenue risk',
      theme: 'Revenue',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_water_electricity_distribution_losses',
      name: 'Water/electricity distribution losses',
      theme: 'Revenue',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_unauthorised_expenditure',
      name: 'Unauthorised expenditure',
      theme: 'Revenue',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_fruitless_and_wasteful_expenditure',
      name: 'Fruitless and wasteful expenditure',
      theme: 'Revenue',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_agsa_audit_opinion',
      name: 'AGSA audit opinion',
      theme: 'Audit',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_clean_audit_status',
      name: 'Clean audit status',
      theme: 'Audit',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_audit_outcome_movement_over_time',
      name: 'Audit outcome movement over time',
      theme: 'Audit',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_quality_of_submitted_afs',
      name: 'Quality of submitted AFS',
      theme: 'Audit',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_reliance_on_audit_process_to_correct_afs',
      name: 'Reliance on audit process to correct AFS',
      theme: 'Audit',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_material_compliance_findings',
      name: 'Material compliance findings',
      theme: 'Compliance',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_repeat_compliance_findings',
      name: 'Repeat compliance findings',
      theme: 'Compliance',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_consequence_management_findings',
      name: 'Consequence management findings',
      theme: 'Compliance',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_material_irregularities_identified',
      name: 'Material irregularities identified',
      theme: 'Compliance',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_mi_resolved_recovery_action',
      name: 'MI resolved/recovery action',
      theme: 'Compliance',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_irregular_expenditure',
      name: 'Irregular expenditure',
      theme: 'Procurement',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_scm_compliance_findings',
      name: 'SCM compliance findings',
      theme: 'Procurement',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_competitive_bidding_compliance',
      name: 'Competitive bidding compliance',
      theme: 'Procurement',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_contract_management_findings',
      name: 'Contract management findings',
      theme: 'Procurement',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_conflict_of_interest_indicators',
      name: 'Conflict-of-interest indicators',
      theme: 'Procurement',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_mm_stability',
      name: 'MM stability',
      theme: 'Institutional',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_cfo_stability',
      name: 'CFO stability',
      theme: 'Institutional',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_key_vacancy_risk',
      name: 'Key vacancy risk',
      theme: 'Institutional',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_internal_control_assessment',
      name: 'Internal control assessment',
      theme: 'Institutional',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_ict_systems_functionality',
      name: 'ICT / systems functionality',
      theme: 'Institutional',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_idp_sdbip_alignment',
      name: 'IDP / SDBIP alignment',
      theme: 'Planning',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_performance_report_credibility',
      name: 'Performance report credibility',
      theme: 'Planning',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_usefulness_reliability_of_indicators',
      name: 'Usefulness/reliability of indicators',
      theme: 'Planning',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_timely_submission',
      name: 'Timely submission',
      theme: 'Planning',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_public_availability_of_info',
      name: 'Public availability of info',
      theme: 'Transparency',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_access_to_piped_water',
      name: 'Access to piped water',
      theme: 'Services',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_access_to_electricity',
      name: 'Access to electricity',
      theme: 'Services',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_access_to_refuse_removal',
      name: 'Access to refuse removal',
      theme: 'Services',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_outage_interruption_risk',
      name: 'Outage/interruption risk',
      theme: 'Services',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_complaint_resolution',
      name: 'Complaint resolution',
      theme: 'Services',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_capital_expenditure_performance',
      name: 'Capital expenditure performance',
      theme: 'Infrastructure',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_maintenance_backlog',
      name: 'Maintenance backlog',
      theme: 'Infrastructure',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_road_maintenance',
      name: 'Road maintenance',
      theme: 'Infrastructure',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_wastewater_compliance_green_drop',
      name: 'Wastewater compliance / Green Drop',
      theme: 'Infrastructure',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_landfill_solid_waste_compliance',
      name: 'Landfill / solid waste compliance',
      theme: 'Infrastructure',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_street_lighting_coverage_functionality',
      name: 'Street lighting coverage/functionality',
      theme: 'Safety',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_cctv_public_surveillance',
      name: 'CCTV/public surveillance',
      theme: 'Safety',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_saps_coordination',
      name: 'SAPS coordination',
      theme: 'Safety',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_violent_crime_burden',
      name: 'Violent crime burden',
      theme: 'Crime',
      model: 'local',
      pillar: null,
    },
    {
      code: 'kg_unemployment_poverty_population_pressure',
      name: 'Unemployment/poverty/population pressure',
      theme: 'Context',
      model: 'local',
      pillar: null,
    },
    {
      code: 'ct_audit_opinion',
      name: 'Audit opinion',
      theme: 'Audit Outcomes',
      model: 'metro',
      pillar: 'audit_outcomes',
    },
    {
      code: 'ct_audit_trend',
      name: 'Audit trend',
      theme: 'Audit Outcomes',
      model: 'metro',
      pillar: 'audit_outcomes',
    },
    {
      code: 'ct_afs_quality',
      name: 'AFS quality',
      theme: 'Audit Outcomes',
      model: 'metro',
      pillar: 'audit_outcomes',
    },
    {
      code: 'ct_performance_reporting',
      name: 'Performance reporting',
      theme: 'Audit Outcomes',
      model: 'metro',
      pillar: 'audit_outcomes',
    },
    {
      code: 'ct_audit_action_plan_discipline',
      name: 'Audit action-plan discipline',
      theme: 'Audit Outcomes',
      model: 'metro',
      pillar: 'audit_outcomes',
    },
    {
      code: 'ct_material_irregularity_status',
      name: 'Material irregularity status',
      theme: 'Audit Outcomes',
      model: 'metro',
      pillar: 'audit_outcomes',
    },
    {
      code: 'ct_scm_audit_outcome',
      name: 'SCM audit outcome',
      theme: 'Procurement & SCM',
      model: 'metro',
      pillar: 'procurement_scm',
    },
    {
      code: 'ct_bid_specification_discipline',
      name: 'Bid-specification discipline',
      theme: 'Procurement & SCM',
      model: 'metro',
      pillar: 'procurement_scm',
    },
    {
      code: 'ct_city_dispute_status',
      name: 'City dispute status',
      theme: 'Procurement & SCM',
      model: 'metro',
      pillar: 'procurement_scm',
    },
    {
      code: 'ct_non_material_scm_findings',
      name: 'Non-material SCM findings',
      theme: 'Procurement & SCM',
      model: 'metro',
      pillar: 'procurement_scm',
    },
    {
      code: 'ct_irregular_expenditure_balance',
      name: 'Irregular expenditure balance',
      theme: 'Procurement & SCM',
      model: 'metro',
      pillar: 'procurement_scm',
    },
    {
      code: 'ct_demand_plan_procurement_capacity',
      name: 'Demand plan / procurement capacity',
      theme: 'Procurement & SCM',
      model: 'metro',
      pillar: 'procurement_scm',
    },
    {
      code: 'ct_own_revenue_share',
      name: 'Own revenue share',
      theme: 'Financial Management',
      model: 'metro',
      pillar: 'financial_management',
    },
    {
      code: 'ct_total_revenue',
      name: 'Total revenue',
      theme: 'Financial Management',
      model: 'metro',
      pillar: 'financial_management',
    },
    {
      code: 'ct_moody_s_rating',
      name: "Moody's rating",
      theme: 'Financial Management',
      model: 'metro',
      pillar: 'financial_management',
    },
    {
      code: 'ct_operating_margin',
      name: 'Operating margin',
      theme: 'Financial Management',
      model: 'metro',
      pillar: 'financial_management',
    },
    {
      code: 'ct_liquidity_ratio',
      name: 'Liquidity ratio',
      theme: 'Financial Management',
      model: 'metro',
      pillar: 'financial_management',
    },
    {
      code: 'ct_debt_burden',
      name: 'Debt burden',
      theme: 'Financial Management',
      model: 'metro',
      pillar: 'financial_management',
    },
    {
      code: 'ct_creditor_payment_days',
      name: 'Creditor payment days',
      theme: 'Financial Management',
      model: 'metro',
      pillar: 'financial_management',
    },
    {
      code: 'ct_debt_unlikely_to_be_recovered',
      name: 'Debt unlikely to be recovered',
      theme: 'Financial Management',
      model: 'metro',
      pillar: 'financial_management',
    },
    {
      code: 'ct_electricity_losses',
      name: 'Electricity losses',
      theme: 'Financial Management',
      model: 'metro',
      pillar: 'financial_management',
    },
    {
      code: 'ct_repairs_and_maintenance',
      name: 'Repairs and maintenance',
      theme: 'Financial Management',
      model: 'metro',
      pillar: 'financial_management',
    },
    {
      code: 'ct_capital_budget_execution',
      name: 'Capital budget execution',
      theme: 'Financial Management',
      model: 'metro',
      pillar: 'financial_management',
    },
    {
      code: 'ct_water_access',
      name: 'Water access',
      theme: 'Service Delivery & Infrastructure',
      model: 'metro',
      pillar: 'service_delivery',
    },
    {
      code: 'ct_electricity_access',
      name: 'Electricity access',
      theme: 'Service Delivery & Infrastructure',
      model: 'metro',
      pillar: 'service_delivery',
    },
    {
      code: 'ct_refuse_removal',
      name: 'Refuse removal',
      theme: 'Service Delivery & Infrastructure',
      model: 'metro',
      pillar: 'service_delivery',
    },
    {
      code: 'ct_sanitation_access',
      name: 'Sanitation access',
      theme: 'Service Delivery & Infrastructure',
      model: 'metro',
      pillar: 'service_delivery',
    },
    {
      code: 'ct_water_losses',
      name: 'Water losses',
      theme: 'Service Delivery & Infrastructure',
      model: 'metro',
      pillar: 'service_delivery',
    },
    {
      code: 'ct_infrastructure_pipeline',
      name: 'Infrastructure pipeline',
      theme: 'Service Delivery & Infrastructure',
      model: 'metro',
      pillar: 'service_delivery',
    },
    {
      code: 'ct_cape_flats_delivery_gap',
      name: 'Cape Flats delivery gap',
      theme: 'Service Delivery & Infrastructure',
      model: 'metro',
      pillar: 'service_delivery',
    },
    {
      code: 'ct_overall_vacancy_rate',
      name: 'Overall vacancy rate',
      theme: 'Administrative Capacity',
      model: 'metro',
      pillar: 'administrative_capacity',
    },
    {
      code: 'ct_senior_management_vacancy',
      name: 'Senior management vacancy',
      theme: 'Administrative Capacity',
      model: 'metro',
      pillar: 'administrative_capacity',
    },
    {
      code: 'ct_finance_unit_vacancy',
      name: 'Finance unit vacancy',
      theme: 'Administrative Capacity',
      model: 'metro',
      pillar: 'administrative_capacity',
    },
    {
      code: 'ct_municipal_manager_tenure',
      name: 'Municipal manager tenure',
      theme: 'Administrative Capacity',
      model: 'metro',
      pillar: 'administrative_capacity',
    },
    {
      code: 'ct_cfo_tenure',
      name: 'CFO tenure',
      theme: 'Administrative Capacity',
      model: 'metro',
      pillar: 'administrative_capacity',
    },
    {
      code: 'ct_internal_controls',
      name: 'Internal controls',
      theme: 'Administrative Capacity',
      model: 'metro',
      pillar: 'administrative_capacity',
    },
    {
      code: 'ct_integrated_reporting_quality',
      name: 'Integrated reporting quality',
      theme: 'Transparency & Accountability',
      model: 'metro',
      pillar: 'transparency_accountability',
    },
    {
      code: 'ct_agsa_dispute_transparency',
      name: 'AGSA dispute transparency',
      theme: 'Transparency & Accountability',
      model: 'metro',
      pillar: 'transparency_accountability',
    },
    {
      code: 'ct_public_trust_score',
      name: 'Public trust score',
      theme: 'Transparency & Accountability',
      model: 'metro',
      pillar: 'transparency_accountability',
    },
    {
      code: 'ct_citizen_responsiveness',
      name: 'Citizen responsiveness',
      theme: 'Transparency & Accountability',
      model: 'metro',
      pillar: 'transparency_accountability',
    },
    {
      code: 'ct_governance_ratings',
      name: 'Governance ratings',
      theme: 'Transparency & Accountability',
      model: 'metro',
      pillar: 'transparency_accountability',
    },
    {
      code: 'ct_consequence_management_posture',
      name: 'Consequence management posture',
      theme: 'Transparency & Accountability',
      model: 'metro',
      pillar: 'transparency_accountability',
    },
    {
      code: 'ct_unemployment',
      name: 'Unemployment',
      theme: 'Economic Competitiveness',
      model: 'metro',
      pillar: 'economic_competitiveness',
    },
    {
      code: 'ct_employment_gains',
      name: 'Employment gains',
      theme: 'Economic Competitiveness',
      model: 'metro',
      pillar: 'economic_competitiveness',
    },
    {
      code: 'ct_tourism_place_competitiveness',
      name: 'Tourism / place competitiveness',
      theme: 'Economic Competitiveness',
      model: 'metro',
      pillar: 'economic_competitiveness',
    },
    {
      code: 'ct_ease_of_doing_business',
      name: 'Ease of doing business',
      theme: 'Economic Competitiveness',
      model: 'metro',
      pillar: 'economic_competitiveness',
    },
    {
      code: 'ct_poverty_proxy',
      name: 'Poverty proxy',
      theme: 'Spatial Equity & Social Contract',
      model: 'metro',
      pillar: 'spatial_equity',
    },
    {
      code: 'ct_safety_and_violent_crime',
      name: 'Safety and violent crime',
      theme: 'Spatial Equity & Social Contract',
      model: 'metro',
      pillar: 'spatial_equity',
    },
    {
      code: 'ct_housing_pressure',
      name: 'Housing pressure',
      theme: 'Spatial Equity & Social Contract',
      model: 'metro',
      pillar: 'spatial_equity',
    },
    {
      code: 'ct_spatial_integration',
      name: 'Spatial integration',
      theme: 'Spatial Equity & Social Contract',
      model: 'metro',
      pillar: 'spatial_equity',
    },
  ],
  kouga: {
    pillars: [
      {
        pillar: 'financial_management',
        weight: 0.25,
        score: 7.1,
        judgement:
          'Improving but not yet cleanly resilient: surplus in 2025 AFS, stronger investments, but 2025/26 cash shortfall, collection below 95%, and MTREF operating deficits require discipline.',
      },
      {
        pillar: 'audit_outcomes',
        weight: 0.2,
        score: 9.4,
        judgement:
          'Second consecutive clean audit in 2024/25 confirms a genuine governance turnaround, not only a one-year audit event.',
      },
      {
        pillar: 'procurement_scm',
        weight: 0.2,
        score: 8.7,
        judgement:
          'No AGSA SCM findings in the AGSA dashboard evidence; Q3 SCM reporting shows functioning bid committees, and the 2026 restriction policy materially strengthens accountability.',
      },
      {
        pillar: 'service_delivery',
        weight: 0.2,
        score: 7.2,
        judgement:
          'Strong investment narrative and major road, WWTW and digital service projects, but water and electricity losses remain material delivery and revenue risks.',
      },
      {
        pillar: 'administrative_capacity',
        weight: 0.1,
        score: 8.4,
        judgement:
          'Stable leadership, performance management and reporting, but mSCOA system due diligence and data-string alignment are unresolved governance controls.',
      },
      {
        pillar: 'transparency_accountability',
        weight: 0.05,
        score: 8.9,
        judgement:
          'Annual report process, MPAC oversight, public comment window, open meetings and public-facing communication support high accountability.',
      },
    ],
    header: {
      'Final SCI Score': '8.12',
      Classification: 'Highly functional / upward trajectory',
      'Risk posture':
        'Investment-grade governance profile, with infrastructure and liquidity watchlist',
      'Primary upgrade driver':
        'Second consecutive clean audit and stronger procurement controls',
      'Primary risk discount':
        'Water/electricity losses, cash shortfall, operating deficits, mSCOA roadmap gap',
      'Evidence base':
        '2024/25 Oversight Report, 2025 AFS, 2025/26 S71/S72, 2026/27 MTREF, SCM Q3, restriction policy',
    },
    metrics: [
      {
        code: 'kg_cash_flow_sustainability',
        score: 6.8,
        evidence:
          'Investments increased but May 2026 cash commitments exceeded available cash by R54.9m.',
      },
      {
        code: 'kg_funded_unfunded_budget_position',
        score: 6.7,
        evidence:
          'MTREF assessment says funded over MTREF, but operating deficits and debt collection remain risk.',
      },
      {
        code: 'kg_operating_surplus_deficit',
        score: 7,
        evidence: '2025 AFS surplus R27.76m; 2026/27 MTREF budgets operating deficits.',
      },
      {
        code: 'kg_debt_owed_to_eskom_water_boards',
        score: 8,
        evidence: 'No severe arrears signal in provided reports.',
      },
      {
        code: 'kg_creditor_payment_compliance',
        score: 7.8,
        evidence:
          'May 2026 creditors R57.5m, mostly current, but all creditors not reflected in age analysis.',
      },
      {
        code: 'kg_revenue_collection_rate',
        score: 7,
        evidence: '93.24% May 2026 versus 95% norm.',
      },
      {
        code: 'kg_debt_impairment_unrecoverable_revenue_risk',
        score: 5.9,
        evidence:
          'Large irrecoverable debt write-off and rising overdue consumer debt.',
      },
      {
        code: 'kg_water_electricity_distribution_losses',
        score: 5.2,
        evidence:
          'Water/electricity losses specifically flagged; previous AGSA evidence showed high loss ratios.',
      },
      {
        code: 'kg_unauthorised_expenditure',
        score: 9,
        evidence: 'AGSA dashboard evidence shows no 2023/24 closing balance.',
      },
      {
        code: 'kg_fruitless_and_wasteful_expenditure',
        score: 9,
        evidence: 'AGSA dashboard evidence shows no 2023/24 closing balance.',
      },
      {
        code: 'kg_agsa_audit_opinion',
        score: 9.8,
        evidence: 'Second consecutive clean audit in 2024/25.',
      },
      {
        code: 'kg_clean_audit_status',
        score: 9.8,
        evidence: 'Clean audit status maintained.',
      },
      {
        code: 'kg_audit_outcome_movement_over_time',
        score: 9.4,
        evidence:
          'Moved from unqualified with findings to unqualified with no findings, then maintained.',
      },
      {
        code: 'kg_quality_of_submitted_afs',
        score: 9,
        evidence: 'Financial statements fairly present financial position.',
      },
      {
        code: 'kg_reliance_on_audit_process_to_correct_afs',
        score: 8.8,
        evidence:
          'No material finding indication, but prior-period adjustments exist in AFS.',
      },
      {
        code: 'kg_material_compliance_findings',
        score: 9.5,
        evidence: 'No material findings in clean audit.',
      },
      {
        code: 'kg_repeat_compliance_findings',
        score: 9.5,
        evidence: 'Clean audit suggests no repeat material compliance findings.',
      },
      {
        code: 'kg_consequence_management_findings',
        score: 8.5,
        evidence:
          'Supplier restriction policy materially strengthens consequence management.',
      },
      {
        code: 'kg_material_irregularities_identified',
        score: 9.5,
        evidence: 'AGSA dashboard indicates no MI notifications since 2019.',
      },
      {
        code: 'kg_mi_resolved_recovery_action',
        score: 8.5,
        evidence: 'No active MI burden; recovery not a dominant issue.',
      },
      {
        code: 'kg_irregular_expenditure',
        score: 9,
        evidence: 'AGSA dashboard shows no 2023/24 closing balance.',
      },
      {
        code: 'kg_scm_compliance_findings',
        score: 9.2,
        evidence: 'No SCM findings in AGSA dashboard evidence.',
      },
      {
        code: 'kg_competitive_bidding_compliance',
        score: 8.7,
        evidence:
          'Bid committees established and functioning; tender activity documented.',
      },
      {
        code: 'kg_contract_management_findings',
        score: 8.2,
        evidence:
          'Restriction policy and SCM processes improve controls, but implementation gaps remain.',
      },
      {
        code: 'kg_conflict_of_interest_indicators',
        score: 7.5,
        evidence:
          'Policy framework addresses abuse/collusion; no supplier-director data layer yet.',
      },
      {
        code: 'kg_mm_stability',
        score: 9,
        evidence:
          'MM Charl du Plessis continues as accounting officer in 2026 reports.',
      },
      {
        code: 'kg_cfo_stability',
        score: 8.5,
        evidence: 'CFO reporting structures and sign-off present.',
      },
      {
        code: 'kg_key_vacancy_risk',
        score: 8,
        evidence:
          'Historic AGSA dashboard shows low vacancy, latest docs show functioning admin.',
      },
      {
        code: 'kg_internal_control_assessment',
        score: 8.4,
        evidence: 'Good controls historically; mSCOA system gap reduces score.',
      },
      {
        code: 'kg_ict_systems_functionality',
        score: 6.5,
        evidence:
          'Current financial system not fully compliant; due diligence for new system planned.',
      },
      {
        code: 'kg_idp_sdbip_alignment',
        score: 8.7,
        evidence:
          'Budget/IDP/SDBIP alignment reported; senior management performance plans aligned.',
      },
      {
        code: 'kg_performance_report_credibility',
        score: 9,
        evidence: 'Clean audit and oversight process support credibility.',
      },
      {
        code: 'kg_usefulness_reliability_of_indicators',
        score: 9,
        evidence: 'No performance-report findings in AGSA dashboard evidence.',
      },
      {
        code: 'kg_timely_submission',
        score: 9,
        evidence:
          'Annual report and budget reports submitted within statutory process.',
      },
      {
        code: 'kg_public_availability_of_info',
        score: 9.2,
        evidence:
          'Annual report public comment process, website publication, open meetings, newsletters.',
      },
      {
        code: 'kg_access_to_piped_water',
        score: 7.8,
        evidence:
          'Census access lower than top Western Cape peers, but coverage is functional.',
      },
      {
        code: 'kg_access_to_electricity',
        score: 8.5,
        evidence: '96.9% from AGSA dashboard evidence.',
      },
      {
        code: 'kg_access_to_refuse_removal',
        score: 8.3,
        evidence: '90.8% from AGSA dashboard evidence.',
      },
      {
        code: 'kg_outage_interruption_risk',
        score: 7.2,
        evidence:
          'Infrastructure upgrades underway but losses and maintenance issues remain.',
      },
      {
        code: 'kg_complaint_resolution',
        score: 8,
        evidence:
          'Call centre, service dashboard and digital service tools strengthen responsiveness.',
      },
      {
        code: 'kg_capital_expenditure_performance',
        score: 6.6,
        evidence:
          '2025 capital overperformed vs final budget but May 2026 YTD was only 28.13%.',
      },
      {
        code: 'kg_maintenance_backlog',
        score: 7.2,
        evidence: 'R200m road reseal and R&M ramp-up; backlog still material.',
      },
      {
        code: 'kg_road_maintenance',
        score: 8,
        evidence: 'R200m reseal programme and R26.5m St Francis road upgrade.',
      },
      {
        code: 'kg_wastewater_compliance_green_drop',
        score: 7.4,
        evidence: 'WWTW upgrades and target to reach minimum 70% Green Drop.',
      },
      {
        code: 'kg_landfill_solid_waste_compliance',
        score: 7.5,
        evidence:
          'Waste diversion/recycling and environmental initiatives, but landfill provision noted.',
      },
      {
        code: 'kg_street_lighting_coverage_functionality',
        score: 7.4,
        evidence:
          'Street/road upgrades and safety focus; detailed asset data not complete.',
      },
      {
        code: 'kg_cctv_public_surveillance',
        score: 7.6,
        evidence:
          'Digital and service dashboard improvements, but comprehensive CCTV data gap.',
      },
      {
        code: 'kg_saps_coordination',
        score: 7.8,
        evidence:
          'Safety identified in municipal strategy; MPAC proposes stronger safety directorate.',
      },
      {
        code: 'kg_violent_crime_burden',
        score: 6.8,
        evidence:
          'Contextual risk not fully under municipal control; safety institutional response still developing.',
      },
      {
        code: 'kg_unemployment_poverty_population_pressure',
        score: 7,
        evidence:
          'Population likely underestimated; growth pressures on equitable share and services.',
      },
    ],
    progression: [
      {
        year: '2020/21',
        audit: 'Unqualified with findings',
        signal:
          'Baseline functional municipality, but audit findings, weak performance-report quality and infrastructure losses limited confidence.',
        overall: 5.72,
        pillars: {
          financial_management: 5.6,
          audit_outcomes: 5.9,
          procurement_scm: 5.6,
          service_delivery: 5.5,
          administrative_capacity: 5.9,
          transparency_accountability: 5.8,
        },
      },
      {
        year: '2021/22',
        audit: 'Unqualified with findings',
        signal:
          'Slight improvement in governance controls but still not clean; performance-report quality remained poor.',
        overall: 6.03,
        pillars: {
          financial_management: 5.9,
          audit_outcomes: 6.1,
          procurement_scm: 6,
          service_delivery: 5.8,
          administrative_capacity: 6.2,
          transparency_accountability: 6.1,
        },
      },
      {
        year: '2022/23',
        audit: 'Unqualified with findings',
        signal:
          'Improvement phase before clean audit; institutional capability stronger, but findings and infrastructure weaknesses remained.',
        overall: 6.41,
        pillars: {
          financial_management: 6.2,
          audit_outcomes: 6.5,
          procurement_scm: 6.4,
          service_delivery: 6.1,
          administrative_capacity: 6.7,
          transparency_accountability: 6.5,
        },
      },
      {
        year: '2023/24',
        audit: 'Unqualified with no findings',
        signal:
          'Breakthrough year: clean audit, no performance-report findings, no compliance findings and no SCM findings.',
        overall: 7.78,
        pillars: {
          financial_management: 6.9,
          audit_outcomes: 8.7,
          procurement_scm: 8.2,
          service_delivery: 6.8,
          administrative_capacity: 7.8,
          transparency_accountability: 8.1,
        },
      },
      {
        year: '2024/25',
        audit: 'Unqualified with no material findings',
        signal:
          'Second consecutive clean audit; stronger SCM/restriction architecture; public accountability improved, but cash, collection and capital-execution risks remain.',
        overall: 8.12,
        pillars: {
          financial_management: 7.1,
          audit_outcomes: 9.4,
          procurement_scm: 8.7,
          service_delivery: 7.2,
          administrative_capacity: 8.4,
          transparency_accountability: 8.9,
        },
      },
    ],
  },
  capetown: {
    pillars: [
      {
        pillar: 'financial_management',
        weight: 0.18,
        score: 8.3,
        judgement:
          "Downgraded to 7.9: Moody's remains strong, but creditor days, debt impairment, electricity losses, lower maintenance and 2024/25 SCM regression reduce the score.",
      },
      {
        pillar: 'audit_outcomes',
        weight: 0.12,
        score: 8,
        judgement:
          'Reduced from clean-audit scoring: 2024/25 is unqualified with findings rather than clean, while financial statements remain fairly presented.',
      },
      {
        pillar: 'procurement_scm',
        weight: 0.12,
        score: 7.6,
        judgement:
          'Materially reduced: procurement/SCM non-compliance is the reason for audit regression; City disputes AGSA interpretation.',
      },
      {
        pillar: 'service_delivery',
        weight: 0.15,
        score: 8.5,
        judgement:
          'Strong metro-wide access and capex, but Cape Flats delivery gap and maintenance/electricity-loss issues prevent a higher score.',
      },
      {
        pillar: 'administrative_capacity',
        weight: 0.13,
        score: 9.3,
        judgement:
          'Still very strong: low vacancies, long CFO tenure, strong finance unit and institutional depth.',
      },
      {
        pillar: 'transparency_accountability',
        weight: 0.1,
        score: 7.8,
        judgement:
          'Strong reporting, but public trust, SCM dispute and Cape Flats accountability gap reduce the score.',
      },
      {
        pillar: 'economic_competitiveness',
        weight: 0.1,
        score: 8.7,
        judgement: 'Strong jobs, tourism, business climate and investor platform.',
      },
      {
        pillar: 'spatial_equity',
        weight: 0.1,
        score: 6.3,
        judgement:
          'Lowest pillar: Public Protector/Cape Flats gap, poverty, safety and housing risk remain constitutional constraints.',
      },
    ],
    metrics: [
      {
        code: 'ct_audit_opinion',
        score: 7.7,
        raw: null,
        evidence:
          'Unqualified with findings for 2024/25; prior clean-audit streak broken',
        source: 'AGSA / CCT AFS 2025',
        interp:
          'High-quality AFS, but not a clean audit due to compliance/SCM findings.',
      },
      {
        code: 'ct_audit_trend',
        score: 7.5,
        raw: null,
        evidence: 'Clean audits 2021/22-2023/24; regressed in 2024/25',
        source: 'AGSA / CCT IAR',
        interp: 'Trend remains strong but regression must be priced.',
      },
      {
        code: 'ct_afs_quality',
        score: 9.3,
        raw: null,
        evidence:
          'Financial statements fairly present financial position and performance',
        source: 'AFS 2025',
        interp: 'No financial misstatement finding in the AG opinion.',
      },
      {
        code: 'ct_performance_reporting',
        score: 7.4,
        raw: null,
        evidence:
          'No residual findings, but poor initial quality in recent AGSA profile',
        source: 'AGSA profile',
        interp:
          'Corrected performance reporting still indicates quality-control weakness.',
      },
      {
        code: 'ct_audit_action_plan_discipline',
        score: 8,
        raw: null,
        evidence:
          'Zero repeat audit findings reported by City, but 2024/25 dispute exists',
        source: 'CCT IAR / AGSA',
        interp: 'Strong discipline, but dispute lowers confidence until resolved.',
      },
      {
        code: 'ct_material_irregularity_status',
        score: 8,
        raw: 2,
        evidence: '2 MIs since 2019; both resolved',
        source: 'AGSA profile',
        interp: 'Resolved MIs reduce risk, but history remains a governance signal.',
      },
      {
        code: 'ct_scm_audit_outcome',
        score: 6.8,
        raw: null,
        evidence: 'Procurement and SCM non-compliance caused downgrade',
        source: 'AGSA / City management comments',
        interp: 'Major downward adjustment from prior dashboard.',
      },
      {
        code: 'ct_bid_specification_discipline',
        score: 6.9,
        raw: null,
        evidence: 'AGSA noted weaknesses around bid specifications/evaluations',
        source: 'AGSA / CCT comments',
        interp:
          'Core issue is institutional discipline rather than financial statements.',
      },
      {
        code: 'ct_city_dispute_status',
        score: 7.6,
        raw: null,
        evidence: 'City formally disputes AGSA interpretation and may seek review',
        source: 'CCT IAR 2024/25',
        interp: 'Dispute means risk is not settled, but cannot be ignored.',
      },
      {
        code: 'ct_non_material_scm_findings',
        score: 7.2,
        raw: null,
        evidence:
          'Uncompetitive/unfair procurement; awards to connected parties in AGSA profile',
        source: 'AGSA profile',
        interp: 'Non-material does not mean non-significant for public trust.',
      },
      {
        code: 'ct_irregular_expenditure_balance',
        score: 7.3,
        raw: 626.12,
        evidence: 'R626.12m closing balance in AGSA profile',
        source: 'AGSA profile',
        interp: 'Material quantum requiring transparency and consequence management.',
      },
      {
        code: 'ct_demand_plan_procurement_capacity',
        score: 9.7,
        raw: 100,
        evidence: '100% of tenders in procurement demand plan completed',
        source: 'CCT IAR 2024/25',
        interp: 'Scale and delivery capacity remain strong despite findings.',
      },
      {
        code: 'ct_own_revenue_share',
        score: 9.2,
        raw: 84,
        evidence: '84% own revenue',
        source: 'AGSA profile',
        interp: 'Excellent financial autonomy.',
      },
      {
        code: 'ct_total_revenue',
        score: 9.1,
        raw: 58.96,
        evidence: 'R58.96bn',
        source: 'AGSA profile',
        interp: 'Large, diversified metro revenue base.',
      },
      {
        code: 'ct_moody_s_rating',
        score: 9,
        raw: null,
        evidence: 'Ba2 positive outlook',
        source: "Moody's 2026",
        interp: 'Credit-positive benchmark, but still below investment grade.',
      },
      {
        code: 'ct_operating_margin',
        score: 8.8,
        raw: 12.5,
        evidence: '12.5% FY2025',
        source: "Moody's 2026",
        interp: 'Sound operating performance.',
      },
      {
        code: 'ct_liquidity_ratio',
        score: 8.7,
        raw: 23.5,
        evidence: '23.5% FY2025',
        source: "Moody's 2026",
        interp: 'Strong liquidity buffer.',
      },
      {
        code: 'ct_debt_burden',
        score: 8.5,
        raw: 11.8,
        evidence: '11.8% FY2025',
        source: "Moody's 2026",
        interp: 'Moderate debt burden.',
      },
      {
        code: 'ct_creditor_payment_days',
        score: 5.6,
        raw: 68,
        evidence: '68 days',
        source: 'AGSA profile',
        interp: 'Material weakness against 30-day payment norm.',
      },
      {
        code: 'ct_debt_unlikely_to_be_recovered',
        score: 6.7,
        raw: 74,
        evidence: '74%',
        source: 'AGSA profile',
        interp: 'Largest financial-health weakness and social affordability signal.',
      },
      {
        code: 'ct_electricity_losses',
        score: 8,
        raw: 11,
        evidence: '11.0% / R633m',
        source: 'AGSA profile',
        interp:
          'Above Treasury norm; also flagged as material electricity losses in AFS.',
      },
      {
        code: 'ct_repairs_and_maintenance',
        score: 8.1,
        raw: 5.9,
        evidence: '5.9% of PPE',
        source: 'AGSA profile',
        interp: 'Below 8% norm despite large capex programme.',
      },
      {
        code: 'ct_capital_budget_execution',
        score: 9.2,
        raw: 92.3,
        evidence: '92.3% capital budget spend; R9.29bn capex',
        source: 'CCT IAR 2024/25',
        interp: 'Excellent delivery capacity.',
      },
      {
        code: 'ct_water_access',
        score: 8.6,
        raw: 92.7,
        evidence: '92.7% piped water inside dwelling; 99.6% on property/within 200m',
        source: 'AGSA profile / IAR',
        interp: 'Strong metro-wide coverage, but localised Cape Flats gaps remain.',
      },
      {
        code: 'ct_electricity_access',
        score: 8.7,
        raw: 96.7,
        evidence: '96.7% electricity for lighting',
        source: 'AGSA profile',
        interp: 'Strong access indicator.',
      },
      {
        code: 'ct_refuse_removal',
        score: 8,
        raw: 91.4,
        evidence: '91.4% weekly refuse removal',
        source: 'AGSA profile',
        interp: 'Good metro-wide score, but dumping/waste hot spots remain.',
      },
      {
        code: 'ct_sanitation_access',
        score: 8.2,
        raw: 93.4,
        evidence: '93.4% flush toilet / 97.1% adequate sanitation',
        source: 'AGSA profile / IAR',
        interp: 'Strong city-level data, but informal-settlement gaps weigh down.',
      },
      {
        code: 'ct_water_losses',
        score: 9.5,
        raw: 5.9,
        evidence: '5.9%',
        source: 'AGSA profile',
        interp: 'Outstanding technical water-loss performance.',
      },
      {
        code: 'ct_infrastructure_pipeline',
        score: 9,
        raw: 118,
        evidence: 'R118bn ten-year infrastructure pipeline',
        source: 'CCT IAR 2024/25',
        interp: 'National benchmark for municipal infrastructure planning.',
      },
      {
        code: 'ct_cape_flats_delivery_gap',
        score: 7.2,
        raw: null,
        evidence:
          'Public Protector service-failure finding retained as separate discount',
        source: 'Public Protector report',
        interp: 'Constitutional dignity gap undermines metro-wide averages.',
      },
      {
        code: 'ct_overall_vacancy_rate',
        score: 8.8,
        raw: 7.4,
        evidence: '7.4%',
        source: 'AGSA profile',
        interp: 'Strong staffing stability for a metro.',
      },
      {
        code: 'ct_senior_management_vacancy',
        score: 8.8,
        raw: 7,
        evidence: '7.0%',
        source: 'AGSA profile',
        interp: 'Strong senior capacity.',
      },
      {
        code: 'ct_finance_unit_vacancy',
        score: 9.5,
        raw: 1,
        evidence: '1.0%',
        source: 'AGSA profile',
        interp: 'Very strong finance-unit capacity.',
      },
      {
        code: 'ct_municipal_manager_tenure',
        score: 10,
        raw: 74,
        evidence: '74 months',
        source: 'AGSA profile',
        interp: 'Leadership stability supports control environment.',
      },
      {
        code: 'ct_cfo_tenure',
        score: 10,
        raw: 148,
        evidence: '148 months',
        source: 'AGSA profile',
        interp: 'Exceptional finance leadership continuity.',
      },
      {
        code: 'ct_internal_controls',
        score: 8.6,
        raw: null,
        evidence: 'All categories good in AGSA profile',
        source: 'AGSA profile',
        interp: 'Still reduced slightly for 2024/25 SCM regression.',
      },
      {
        code: 'ct_integrated_reporting_quality',
        score: 9,
        raw: null,
        evidence: 'National recognition / awards for reporting',
        source: 'CCT IAR 2024/25',
        interp: 'Strong transparency architecture.',
      },
      {
        code: 'ct_agsa_dispute_transparency',
        score: 8.4,
        raw: null,
        evidence: 'Management comments disclosed in IAR',
        source: 'CCT IAR 2024/25',
        interp: 'Dispute is disclosed; this supports transparency.',
      },
      {
        code: 'ct_public_trust_score',
        score: 6.2,
        raw: 2.9,
        evidence: '2.9/5 in 2024/25',
        source: 'CCT IAR 2024/25',
        interp: 'Trust is stable but not high.',
      },
      {
        code: 'ct_citizen_responsiveness',
        score: 6.6,
        raw: null,
        evidence:
          'Public Protector report shows responsiveness gap in vulnerable communities',
        source: 'Public Protector report',
        interp: 'Constitutional accountability must be localised.',
      },
      {
        code: 'ct_governance_ratings',
        score: 8.8,
        raw: null,
        evidence: 'Top governance performer / benchmark status',
        source: 'CCT IAR 2024/25',
        interp: 'External recognition supports high governance baseline.',
      },
      {
        code: 'ct_consequence_management_posture',
        score: 7.5,
        raw: null,
        evidence: 'Disciplinary board established; audit dispute remains',
        source: 'AGSA profile / IAR',
        interp: 'Accountability strong overall but SCM issue lowers score.',
      },
      {
        code: 'ct_unemployment',
        score: 8.6,
        raw: 19.8,
        evidence: '19.8% Q4 2025; lowest among metros in EPIC table',
        source: 'EPIC 2025 Q4',
        interp: 'Best metro labour-market position.',
      },
      {
        code: 'ct_employment_gains',
        score: 9,
        raw: 297019,
        evidence: '297,019 net new jobs 2020-2024',
        source: 'CCT IAR 2024/25',
        interp: 'Strong jobs signal.',
      },
      {
        code: 'ct_tourism_place_competitiveness',
        score: 8.7,
        raw: null,
        evidence: 'Global destination campaign; tourism as job multiplier',
        source: 'EPIC 2025 Q4',
        interp: 'Strong investor and tourism narrative.',
      },
      {
        code: 'ct_ease_of_doing_business',
        score: 8.5,
        raw: null,
        evidence:
          'Improvements in wayleaves, land-use approvals and service connections',
        source: 'EPIC 2025 Q4',
        interp: 'Strong reform signal.',
      },
      {
        code: 'ct_poverty_proxy',
        score: 6.2,
        raw: 18.2,
        evidence: '18.2% below poverty line by BNG proxy',
        source: 'CCT IAR 2024/25',
        interp: 'Poverty remains major constitutional challenge.',
      },
      {
        code: 'ct_safety_and_violent_crime',
        score: 5.8,
        raw: null,
        evidence:
          'Murder rate above national average; gang violence in marginalised areas',
        source: 'CCT IAR 2024/25',
        interp: 'Safety constrains dignity and investment in poorer areas.',
      },
      {
        code: 'ct_housing_pressure',
        score: 6,
        raw: null,
        evidence:
          "Housing shortages and informal settlements explicitly flagged by Moody's ESG risks",
        source: "Moody's / IAR",
        interp: 'Housing is the most visible social-contract gap.',
      },
      {
        code: 'ct_spatial_integration',
        score: 7,
        raw: null,
        evidence:
          'IDP prioritises spatial integration, but Cape Flats service gap persists',
        source: 'IDP / Public Protector',
        interp: 'Plan is strong; execution remains uneven.',
      },
    ],
  },
};
